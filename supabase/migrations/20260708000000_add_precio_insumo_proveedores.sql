-- ============================================================
-- insumo_proveedores: agregar precio_actual_centavos
--
-- Causa raíz confirmada vía information_schema: esta columna nunca
-- existió en la base real (insumo_proveedores solo tenía id, insumo_id,
-- proveedor_id, es_principal, created_at). No es una pérdida de dato,
-- es un alta nueva. Tabla vacía, sin backfill necesario.
-- ============================================================

alter table insumo_proveedores
  add column precio_actual_centavos integer not null default 0;
