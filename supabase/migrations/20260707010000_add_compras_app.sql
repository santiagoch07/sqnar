-- ============================================================
-- empresa_apps: habilitar app_slug 'compras'
-- Separa el módulo de Inventario en dos apps activables por
-- empresa: 'inventario' y 'compras'.
--
-- Postgres no permite alterar un CHECK existente; se reemplaza con
-- DROP + ADD incluyendo los 5 valores previos más 'compras'.
-- ============================================================

alter table empresa_apps drop constraint empresa_apps_app_slug_check;

alter table empresa_apps add constraint empresa_apps_app_slug_check
  check (app_slug = any (array['pos'::text, 'finanzas'::text, 'equipo'::text, 'productos'::text, 'inventario'::text, 'compras'::text]));
