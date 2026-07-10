-- ============================================================
-- Módulo Inventario — Paso 1/8: schema inicial
-- Tablas: insumos, empaques_insumo, proveedores, insumo_proveedores,
--         historial_precios, producto_insumos, movimientos_inventario
--
-- Sin RLS: la seguridad multi-tenant vive en la app vía
-- getEmpresaIdFromSession() (mismo patrón que el resto del proyecto,
-- confirmado sin políticas en productos). insumos y proveedores llevan
-- empresa_id directo; las tablas hijas heredan el aislamiento vía join
-- a insumos/productos — deben filtrarse siempre desde el backend.
--
-- Este paso es solo schema. NO incluye el RPC transaccional de
-- descuento de stock ni UI — eso es en pasos posteriores.
-- ============================================================

create extension if not exists pgcrypto;

-- ── insumos ──────────────────────────────────────────────────
create table insumos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  nombre text not null,
  unidad_medida text not null,
  cantidad_actual numeric not null default 0,
  punto_reorden numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index insumos_empresa_id_idx on insumos (empresa_id);

-- ── empaques_insumo ──────────────────────────────────────────
create table empaques_insumo (
  id uuid primary key default gen_random_uuid(),
  insumo_id uuid not null references insumos(id) on delete cascade,
  nombre text not null,
  -- factor de conversión a la unidad base del insumo (ej. "Bolsa 900g" -> 900)
  factor_conversion numeric not null check (factor_conversion > 0),
  created_at timestamptz not null default now()
);

create index empaques_insumo_insumo_id_idx on empaques_insumo (insumo_id);

-- ── proveedores ──────────────────────────────────────────────
create table proveedores (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  nombre text not null,
  contacto text,
  notas text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index proveedores_empresa_id_idx on proveedores (empresa_id);

-- ── insumo_proveedores ───────────────────────────────────────
create table insumo_proveedores (
  id uuid primary key default gen_random_uuid(),
  insumo_id uuid not null references insumos(id) on delete cascade,
  proveedor_id uuid not null references proveedores(id) on delete cascade,
  es_principal boolean not null default false,
  -- precio vigente cotizado por este proveedor para este insumo; se
  -- actualiza junto con historial_precios en cada compra/alta.
  precio_actual_centavos integer not null default 0,
  created_at timestamptz not null default now(),
  unique (insumo_id, proveedor_id)
);

create index insumo_proveedores_insumo_id_idx on insumo_proveedores (insumo_id);
create index insumo_proveedores_proveedor_id_idx on insumo_proveedores (proveedor_id);

-- garantiza un solo proveedor principal por insumo
create unique index insumo_proveedores_principal_unico
  on insumo_proveedores (insumo_id)
  where es_principal = true;

-- ── historial_precios ────────────────────────────────────────
create table historial_precios (
  id uuid primary key default gen_random_uuid(),
  insumo_id uuid not null references insumos(id) on delete cascade,
  proveedor_id uuid not null references proveedores(id) on delete cascade,
  precio integer not null, -- centavos MXN
  fecha timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index historial_precios_insumo_id_idx on historial_precios (insumo_id);
create index historial_precios_proveedor_id_idx on historial_precios (proveedor_id);
create index historial_precios_insumo_fecha_idx on historial_precios (insumo_id, fecha desc);

-- ── producto_insumos (receta / BOM) ─────────────────────────
create table producto_insumos (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null references productos(id) on delete cascade,
  insumo_id uuid not null references insumos(id) on delete cascade,
  cantidad_requerida numeric not null check (cantidad_requerida > 0),
  created_at timestamptz not null default now(),
  unique (producto_id, insumo_id)
);

create index producto_insumos_producto_id_idx on producto_insumos (producto_id);
create index producto_insumos_insumo_id_idx on producto_insumos (insumo_id);

-- ── movimientos_inventario ──────────────────────────────────
create table movimientos_inventario (
  id uuid primary key default gen_random_uuid(),
  insumo_id uuid not null references insumos(id) on delete cascade,
  tipo text not null check (tipo in ('venta', 'compra', 'ajuste_manual', 'merma')),
  -- cantidad puede ser positiva o negativa según el tipo de movimiento;
  -- no hay CHECK de signo (compra/ajuste pueden ir en cualquier dirección).
  cantidad numeric not null,
  fecha timestamptz not null default now(),
  -- referencia libre (ej. orden_id como texto si tipo = 'venta')
  referencia text,
  usuario_id uuid references usuarios(id) on delete set null,
  created_at timestamptz not null default now()
);

create index movimientos_inventario_insumo_id_idx on movimientos_inventario (insumo_id);
create index movimientos_inventario_insumo_fecha_idx on movimientos_inventario (insumo_id, fecha desc);
create index movimientos_inventario_usuario_id_idx on movimientos_inventario (usuario_id);

-- ── empresa_apps: habilitar app_slug 'inventario' ───────────
-- Postgres no permite alterar un CHECK existente; se reemplaza con
-- DROP + ADD incluyendo los 4 valores previos más 'inventario'.
alter table empresa_apps drop constraint empresa_apps_app_slug_check;

alter table empresa_apps add constraint empresa_apps_app_slug_check
  check (app_slug = any (array['pos'::text, 'finanzas'::text, 'equipo'::text, 'productos'::text, 'inventario'::text]));
