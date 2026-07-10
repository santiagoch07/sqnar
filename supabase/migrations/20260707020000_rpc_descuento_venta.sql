-- ============================================================
-- RPC: descontar_insumos_por_venta
-- Auto-descuento de inventario al completar una venta. Vive en la
-- base de datos (no en la app) para que el UPDATE de cantidad_actual
-- sea atómico entre cajeros concurrentes.
--
-- Nota de schema: movimientos_inventario NO tiene columna empresa_id
-- (hereda el aislamiento vía insumo_id -> insumos.empresa_id, mismo
-- patrón documentado en 20260707000000_inventario_schema.sql). El
-- aislamiento por empresa aquí se aplica en el UPDATE de insumos
-- (WHERE id = ... AND empresa_id = p_empresa_id); solo se inserta el
-- movimiento si esa fila realmente pertenece a la empresa.
-- ============================================================

create or replace function descontar_insumos_por_venta(
  p_orden_id uuid,
  p_empresa_id uuid
) returns void
language plpgsql
as $$
declare
  v_item record;
  v_receta record;
  v_cantidad_descontar numeric;
  v_insumo_actualizado uuid;
begin
  for v_item in
    select producto_id, cantidad
    from orden_items
    where orden_id = p_orden_id
      and empresa_id = p_empresa_id
  loop
    -- Si el producto no tiene receta en producto_insumos, este loop
    -- simplemente no itera — no es un error, no se descuenta nada.
    for v_receta in
      select insumo_id, cantidad_requerida
      from producto_insumos
      where producto_id = v_item.producto_id
    loop
      v_cantidad_descontar := v_receta.cantidad_requerida * v_item.cantidad;

      -- UPDATE atómico de una sola instrucción: nunca se lee
      -- cantidad_actual primero. Postgres serializa updates
      -- concurrentes sobre la misma fila a nivel de motor.
      -- Se permite negativo a propósito, sin CHECK de mínimo.
      update insumos
      set cantidad_actual = cantidad_actual - v_cantidad_descontar,
          updated_at = now()
      where id = v_receta.insumo_id
        and empresa_id = p_empresa_id
      returning id into v_insumo_actualizado;

      if v_insumo_actualizado is not null then
        insert into movimientos_inventario (insumo_id, tipo, cantidad, referencia)
        values (v_receta.insumo_id, 'venta', -v_cantidad_descontar, p_orden_id::text);
      end if;

      v_insumo_actualizado := null;
    end loop;
  end loop;
end;
$$;
