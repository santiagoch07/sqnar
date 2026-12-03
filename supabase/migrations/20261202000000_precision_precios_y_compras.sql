-- ============================================================
-- Inventario — precisión de precios, ajuste atómico, gestión de
-- proveedores y registro de compras.
--
-- Correr COMPLETO en Supabase SQL Editor. Es seguro correrlo aunque
-- 20260725000000_rpc_crear_insumo_completo.sql no se haya corrido:
-- este archivo redefine esa función.
--
-- Qué cambia:
--   1. precio por unidad base pasa de integer a numeric(18,6).
--      Antes $25/L de leche (2.5 centavos/ml) se guardaba como 3.
--   2. crear_insumo_completo: ya no trunca el precio a entero.
--   3. ajustar_stock_insumo: ajuste manual en una sola instrucción
--      (antes la app leía, sumaba y escribía — dos ajustes
--      simultáneos se pisaban).
--   4. vincular_proveedor_insumo / marcar_proveedor_principal.
--   5. Tabla compras_insumos + RPC registrar_compra.
-- ============================================================

-- ── 1. Precisión ─────────────────────────────────────────────
-- Las columnas conservan su nombre: siguen siendo centavos MXN por
-- unidad base (g, ml, pza), ahora con 6 decimales.
alter table insumo_proveedores
  alter column precio_actual_centavos type numeric(18,6);

alter table historial_precios
  alter column precio type numeric(18,6);

-- ── 2. crear_insumo_completo (sin truncar precio) ────────────
create or replace function crear_insumo_completo(
  p_empresa_id         uuid,
  p_nombre             text,
  p_unidad_medida      text,
  p_punto_reorden      numeric  default 0,
  p_empaques           jsonb    default '[]',
  p_proveedor_entradas jsonb    default '[]'
)
returns jsonb
language plpgsql
as $$
declare
  v_insumo_id    uuid;
  v_proveedor_id uuid;
  v_precio       numeric(18,6);
  v_rec          record;
begin
  insert into insumos (empresa_id, nombre, unidad_medida, punto_reorden)
  values (p_empresa_id, p_nombre, p_unidad_medida, p_punto_reorden)
  returning id into v_insumo_id;

  for v_rec in
    select e from jsonb_array_elements(p_empaques) as e
  loop
    insert into empaques_insumo (insumo_id, nombre, factor_conversion)
    values (
      v_insumo_id,
      v_rec.e->>'nombre',
      (v_rec.e->>'factor_conversion')::numeric
    );
  end loop;

  for v_rec in
    select e from jsonb_array_elements(p_proveedor_entradas) as e
  loop
    if (v_rec.e->>'proveedor_id') is not null then
      v_proveedor_id := (v_rec.e->>'proveedor_id')::uuid;

      if not exists (
        select 1 from proveedores
        where id = v_proveedor_id
          and empresa_id = p_empresa_id
      ) then
        raise exception 'Proveedor % no pertenece a esta empresa', v_proveedor_id;
      end if;
    else
      -- Reutiliza un proveedor de la empresa con el mismo nombre
      -- antes de crear uno duplicado.
      select id into v_proveedor_id
      from proveedores
      where empresa_id = p_empresa_id
        and lower(trim(nombre)) = lower(trim(v_rec.e->>'nombre_proveedor'))
      limit 1;

      if v_proveedor_id is null then
        insert into proveedores (empresa_id, nombre, contacto, notas)
        values (
          p_empresa_id,
          trim(v_rec.e->>'nombre_proveedor'),
          nullif(v_rec.e->>'contacto', ''),
          nullif(v_rec.e->>'notas', '')
        )
        returning id into v_proveedor_id;
      end if;
    end if;

    v_precio := round((v_rec.e->>'precio_unitario_centavos')::numeric, 6);

    insert into insumo_proveedores (insumo_id, proveedor_id, es_principal, precio_actual_centavos)
    values (
      v_insumo_id,
      v_proveedor_id,
      coalesce((v_rec.e->>'es_principal')::boolean, false),
      v_precio
    );

    insert into historial_precios (insumo_id, proveedor_id, precio, fecha)
    values (v_insumo_id, v_proveedor_id, v_precio, now());

    v_proveedor_id := null;
  end loop;

  return jsonb_build_object('insumo_id', v_insumo_id, 'ok', true);
end;
$$;

-- ── 3. ajustar_stock_insumo ──────────────────────────────────
create or replace function ajustar_stock_insumo(
  p_empresa_id uuid,
  p_insumo_id  uuid,
  p_delta      numeric,
  p_motivo     text,
  p_usuario_id uuid default null
)
returns jsonb
language plpgsql
as $$
declare
  v_insumo insumos%rowtype;
begin
  if p_delta is null or p_delta = 0 then
    raise exception 'La cantidad del ajuste no puede ser 0';
  end if;

  -- Una sola instrucción: nunca se lee cantidad_actual primero.
  update insumos
  set cantidad_actual = cantidad_actual + p_delta,
      updated_at = now()
  where id = p_insumo_id
    and empresa_id = p_empresa_id
  returning * into v_insumo;

  if v_insumo.id is null then
    raise exception 'Insumo no encontrado';
  end if;

  insert into movimientos_inventario (insumo_id, tipo, cantidad, referencia, usuario_id)
  values (p_insumo_id, 'ajuste_manual', p_delta, p_motivo, p_usuario_id);

  return to_jsonb(v_insumo);
end;
$$;

-- ── 4a. vincular_proveedor_insumo ────────────────────────────
-- Agrega un proveedor a un insumo existente, o actualiza su precio
-- si ya estaba vinculado. Siempre deja registro en historial_precios.
create or replace function vincular_proveedor_insumo(
  p_empresa_id               uuid,
  p_insumo_id                uuid,
  p_proveedor_id             uuid,
  p_nombre_proveedor         text,
  p_contacto                 text,
  p_notas                    text,
  p_es_principal             boolean,
  p_precio_unitario_centavos numeric
)
returns jsonb
language plpgsql
as $$
declare
  v_proveedor_id uuid;
  v_principal    boolean;
  v_precio       numeric(18,6);
begin
  if not exists (
    select 1 from insumos where id = p_insumo_id and empresa_id = p_empresa_id
  ) then
    raise exception 'Insumo no encontrado';
  end if;

  if p_precio_unitario_centavos is null or p_precio_unitario_centavos <= 0 then
    raise exception 'El precio debe ser mayor a 0';
  end if;
  v_precio := round(p_precio_unitario_centavos, 6);

  if p_proveedor_id is not null then
    if not exists (
      select 1 from proveedores where id = p_proveedor_id and empresa_id = p_empresa_id
    ) then
      raise exception 'Proveedor no encontrado';
    end if;
    v_proveedor_id := p_proveedor_id;
  else
    if p_nombre_proveedor is null or trim(p_nombre_proveedor) = '' then
      raise exception 'El nombre del proveedor es requerido';
    end if;

    select id into v_proveedor_id
    from proveedores
    where empresa_id = p_empresa_id
      and lower(trim(nombre)) = lower(trim(p_nombre_proveedor))
    limit 1;

    if v_proveedor_id is null then
      insert into proveedores (empresa_id, nombre, contacto, notas)
      values (p_empresa_id, trim(p_nombre_proveedor), nullif(trim(p_contacto), ''), nullif(trim(p_notas), ''))
      returning id into v_proveedor_id;
    end if;
  end if;

  -- Principal si se pidió, o si el insumo aún no tiene ninguno.
  v_principal := coalesce(p_es_principal, false) or not exists (
    select 1 from insumo_proveedores where insumo_id = p_insumo_id and es_principal
  );

  if v_principal then
    update insumo_proveedores
    set es_principal = false
    where insumo_id = p_insumo_id
      and es_principal
      and proveedor_id <> v_proveedor_id;
  end if;

  insert into insumo_proveedores (insumo_id, proveedor_id, es_principal, precio_actual_centavos)
  values (p_insumo_id, v_proveedor_id, v_principal, v_precio)
  on conflict (insumo_id, proveedor_id) do update
    set precio_actual_centavos = excluded.precio_actual_centavos,
        es_principal = insumo_proveedores.es_principal or excluded.es_principal;

  insert into historial_precios (insumo_id, proveedor_id, precio, fecha)
  values (p_insumo_id, v_proveedor_id, v_precio, now());

  return jsonb_build_object('proveedor_id', v_proveedor_id, 'es_principal', v_principal, 'ok', true);
end;
$$;

-- ── 4b. marcar_proveedor_principal ───────────────────────────
-- Dos instrucciones en una transacción: el índice único parcial
-- (un solo principal por insumo) no permite hacerlo en un UPDATE.
create or replace function marcar_proveedor_principal(
  p_empresa_id          uuid,
  p_insumo_id           uuid,
  p_insumo_proveedor_id uuid
)
returns void
language plpgsql
as $$
begin
  if not exists (
    select 1 from insumos where id = p_insumo_id and empresa_id = p_empresa_id
  ) then
    raise exception 'Insumo no encontrado';
  end if;

  if not exists (
    select 1 from insumo_proveedores
    where id = p_insumo_proveedor_id and insumo_id = p_insumo_id
  ) then
    raise exception 'Proveedor no vinculado a este insumo';
  end if;

  update insumo_proveedores
  set es_principal = false
  where insumo_id = p_insumo_id and es_principal and id <> p_insumo_proveedor_id;

  update insumo_proveedores
  set es_principal = true
  where id = p_insumo_proveedor_id;
end;
$$;

-- ── 5. Compras ───────────────────────────────────────────────
-- Se llama compras_insumos (no "compras") para no chocar con la
-- tabla de la app de Compras que se revirtió en julio, por si
-- quedó creada en la base.
create table if not exists compras_insumos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  insumo_id uuid not null references insumos(id) on delete cascade,
  proveedor_id uuid not null references proveedores(id) on delete restrict,
  -- Cómo se compró: "3 × Bolsa 900g". empaque_nombre NULL = se
  -- capturó directo en la unidad base.
  empaque_nombre text,
  cantidad_empaques numeric not null check (cantidad_empaques > 0),
  factor_conversion numeric not null check (factor_conversion > 0),
  -- Lo que entró al inventario, en la unidad base del insumo.
  cantidad_base numeric not null check (cantidad_base > 0),
  costo_total_centavos integer not null check (costo_total_centavos > 0),
  precio_unitario_centavos numeric(18,6) not null,
  fecha date not null default current_date,
  notas text,
  usuario_id uuid references usuarios(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Supabase activa RLS por defecto en las tablas nuevas. El resto del
-- proyecto corre sin RLS (el aislamiento por empresa vive en la app vía
-- getEmpresaIdFromSession), así que sin esta línea todo insert falla con
-- "new row violates row-level security policy". Se quita junto con las
-- demás tablas cuando llegue la fase de RLS con policies por empresa_id.
alter table compras_insumos disable row level security;

create index if not exists compras_insumos_empresa_fecha_idx
  on compras_insumos (empresa_id, fecha desc, created_at desc);
create index if not exists compras_insumos_insumo_id_idx on compras_insumos (insumo_id);
create index if not exists compras_insumos_proveedor_id_idx on compras_insumos (proveedor_id);

-- Registrar una compra en UNA transacción:
--   compra + entrada de stock + movimiento + precio vigente + historial.
create or replace function registrar_compra(
  p_empresa_id           uuid,
  p_insumo_id            uuid,
  p_proveedor_id         uuid,
  p_nombre_proveedor     text,
  p_empaque_nombre       text,
  p_cantidad_empaques    numeric,
  p_factor_conversion    numeric,
  p_costo_total_centavos integer,
  p_fecha                date    default current_date,
  p_notas                text    default null,
  p_usuario_id           uuid    default null,
  p_hacer_principal      boolean default false
)
returns jsonb
language plpgsql
as $$
declare
  v_proveedor_id  uuid;
  v_compra_id     uuid;
  v_cantidad_base numeric;
  v_precio        numeric(18,6);
  v_fecha         date := coalesce(p_fecha, current_date);
  v_fecha_ts      timestamptz;
  v_ultima        timestamptz;
  v_es_vigente    boolean;
  v_principal     boolean;
begin
  if not exists (
    select 1 from insumos where id = p_insumo_id and empresa_id = p_empresa_id
  ) then
    raise exception 'Insumo no encontrado';
  end if;

  if p_cantidad_empaques is null or p_cantidad_empaques <= 0 then
    raise exception 'La cantidad debe ser mayor a 0';
  end if;
  if p_factor_conversion is null or p_factor_conversion <= 0 then
    raise exception 'El contenido del empaque debe ser mayor a 0';
  end if;
  if p_costo_total_centavos is null or p_costo_total_centavos <= 0 then
    raise exception 'El costo total debe ser mayor a 0';
  end if;

  -- Proveedor: existente, o por nombre (se reutiliza si ya existe).
  if p_proveedor_id is not null then
    if not exists (
      select 1 from proveedores where id = p_proveedor_id and empresa_id = p_empresa_id
    ) then
      raise exception 'Proveedor no encontrado';
    end if;
    v_proveedor_id := p_proveedor_id;
  else
    if p_nombre_proveedor is null or trim(p_nombre_proveedor) = '' then
      raise exception 'El proveedor es requerido';
    end if;

    select id into v_proveedor_id
    from proveedores
    where empresa_id = p_empresa_id
      and lower(trim(nombre)) = lower(trim(p_nombre_proveedor))
    limit 1;

    if v_proveedor_id is null then
      insert into proveedores (empresa_id, nombre)
      values (p_empresa_id, trim(p_nombre_proveedor))
      returning id into v_proveedor_id;
    end if;
  end if;

  v_cantidad_base := p_cantidad_empaques * p_factor_conversion;
  v_precio := round(p_costo_total_centavos::numeric / v_cantidad_base, 6);

  insert into compras_insumos (
    empresa_id, insumo_id, proveedor_id, empaque_nombre, cantidad_empaques,
    factor_conversion, cantidad_base, costo_total_centavos,
    precio_unitario_centavos, fecha, notas, usuario_id
  )
  values (
    p_empresa_id, p_insumo_id, v_proveedor_id, nullif(trim(p_empaque_nombre), ''),
    p_cantidad_empaques, p_factor_conversion, v_cantidad_base, p_costo_total_centavos,
    v_precio, v_fecha, nullif(trim(p_notas), ''), p_usuario_id
  )
  returning id into v_compra_id;

  -- Entrada de stock, atómica.
  update insumos
  set cantidad_actual = cantidad_actual + v_cantidad_base,
      updated_at = now()
  where id = p_insumo_id
    and empresa_id = p_empresa_id;

  insert into movimientos_inventario (insumo_id, tipo, cantidad, referencia, usuario_id)
  values (p_insumo_id, 'compra', v_cantidad_base, v_compra_id::text, p_usuario_id);

  -- Historial con la fecha de la compra. Si se captura una compra
  -- atrasada, no debe pisar un precio vigente más reciente.
  v_fecha_ts := case when v_fecha = current_date then now() else v_fecha::timestamptz end;

  select max(fecha) into v_ultima
  from historial_precios
  where insumo_id = p_insumo_id and proveedor_id = v_proveedor_id;

  v_es_vigente := v_ultima is null or v_fecha_ts >= v_ultima;

  insert into historial_precios (insumo_id, proveedor_id, precio, fecha)
  values (p_insumo_id, v_proveedor_id, v_precio, v_fecha_ts);

  v_principal := coalesce(p_hacer_principal, false) or not exists (
    select 1 from insumo_proveedores where insumo_id = p_insumo_id and es_principal
  );

  if v_principal then
    update insumo_proveedores
    set es_principal = false
    where insumo_id = p_insumo_id
      and es_principal
      and proveedor_id <> v_proveedor_id;
  end if;

  insert into insumo_proveedores (insumo_id, proveedor_id, es_principal, precio_actual_centavos)
  values (p_insumo_id, v_proveedor_id, v_principal, v_precio)
  on conflict (insumo_id, proveedor_id) do update
    set precio_actual_centavos = case
          when v_es_vigente then excluded.precio_actual_centavos
          else insumo_proveedores.precio_actual_centavos
        end,
        es_principal = insumo_proveedores.es_principal or excluded.es_principal;

  return jsonb_build_object(
    'compra_id', v_compra_id,
    'proveedor_id', v_proveedor_id,
    'cantidad_base', v_cantidad_base,
    'precio_unitario_centavos', v_precio,
    'ok', true
  );
end;
$$;
