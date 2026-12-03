-- ============================================================
-- RPC transaccional: crear_insumo_completo
-- Usada por POST /api/insumos en la app Compras.
--
-- Qué hace en UNA transacción:
--   1. Inserta en insumos
--   2. Inserta sus empaques_insumo
--   3. Crea o vincula proveedores en insumo_proveedores
--      (precio ya convertido a centavos/unidad-base por el handler TS)
--   4. Siembra historial_precios (columna `precio`, centavos)
--
-- NO toca movimientos_inventario (eso es para registrar compras).
--
-- Input p_proveedor_entradas espera precio_unitario_centavos
-- ya calculado por convertirCompraAUnidadBase() en el handler.
-- ============================================================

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
  v_rec          record;
begin
  -- ── 1. Insertar el insumo ────────────────────────────────
  insert into insumos (empresa_id, nombre, unidad_medida, punto_reorden)
  values (p_empresa_id, p_nombre, p_unidad_medida, p_punto_reorden)
  returning id into v_insumo_id;

  -- ── 2. Insertar empaques_insumo ──────────────────────────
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

  -- ── 3. Crear / vincular proveedores ──────────────────────
  for v_rec in
    select e from jsonb_array_elements(p_proveedor_entradas) as e
  loop
    -- 3a. Proveedor existente o nuevo
    if (v_rec.e->>'proveedor_id') is not null then
      v_proveedor_id := (v_rec.e->>'proveedor_id')::uuid;

      -- Verificar que pertenece a la misma empresa
      if not exists (
        select 1 from proveedores
        where id = v_proveedor_id
          and empresa_id = p_empresa_id
      ) then
        raise exception 'Proveedor % no pertenece a esta empresa', v_proveedor_id;
      end if;
    else
      insert into proveedores (empresa_id, nombre, contacto, notas)
      values (
        p_empresa_id,
        v_rec.e->>'nombre_proveedor',
        nullif(v_rec.e->>'contacto', ''),
        nullif(v_rec.e->>'notas', '')
      )
      returning id into v_proveedor_id;
    end if;

    -- 3b. Vincular insumo ↔ proveedor
    --     precio_unitario_centavos ya viene calculado desde el handler TS
    --     con convertirCompraAUnidadBase(cantidad, factor, costoTotal).
    insert into insumo_proveedores (
      insumo_id,
      proveedor_id,
      es_principal,
      precio_actual_centavos
    )
    values (
      v_insumo_id,
      v_proveedor_id,
      coalesce((v_rec.e->>'es_principal')::boolean, false),
      (v_rec.e->>'precio_unitario_centavos')::integer
    );

    -- 3c. Sembrar historial_precios con el precio inicial
    insert into historial_precios (insumo_id, proveedor_id, precio, fecha)
    values (
      v_insumo_id,
      v_proveedor_id,
      (v_rec.e->>'precio_unitario_centavos')::integer,
      now()
    );
  end loop;

  return jsonb_build_object(
    'insumo_id', v_insumo_id,
    'ok',        true
  );
end;
$$;
