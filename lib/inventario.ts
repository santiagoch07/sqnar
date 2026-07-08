import type { Producto, ProductoInsumo, Insumo, InsumoProveedor } from "@/lib/types";

/**
 * Costo en centavos de una receta, sumando cantidad_requerida × precio
 * del proveedor principal de cada insumo. Si un insumo no tiene proveedor
 * principal asignado (es_principal = true), aporta 0 al total y se reporta
 * en insumosSinPrecio.
 */
export function calcularCostoReceta(
  receta: ProductoInsumo[],
  insumos: Insumo[],
  insumoProveedores: InsumoProveedor[]
): { costoCentavos: number; insumosSinPrecio: string[] } {
  const insumosSinPrecio: string[] = [];

  const costoCentavos = receta.reduce((total, linea) => {
    const principal = insumoProveedores.find(
      (ip) => ip.insumo_id === linea.insumo_id && ip.es_principal
    );

    if (!principal) {
      const insumo = insumos.find((i) => i.id === linea.insumo_id);
      insumosSinPrecio.push(insumo?.nombre ?? linea.insumo_id);
    }

    const precioCentavos = principal?.precio_actual_centavos ?? 0;
    return total + linea.cantidad_requerida * precioCentavos;
  }, 0);

  return { costoCentavos, insumosSinPrecio };
}

/**
 * Estado de disponibilidad de un producto según el stock de sus insumos.
 * 'desactivado' si el producto está apagado manualmente; si no, se toma
 * el mínimo de unidades posibles entre todos los insumos de la receta.
 */
export function calcularEstadoProducto(
  producto: Producto,
  receta: ProductoInsumo[],
  insumos: Insumo[]
): "disponible" | "warning" | "desactivado" {
  if (!producto.disponible) return "desactivado";
  if (receta.length === 0) return "disponible";

  const unidadesPosiblesPorInsumo = receta.map((linea) => {
    const insumo = insumos.find((i) => i.id === linea.insumo_id);
    if (!insumo || insumo.cantidad_actual <= 0) return 0;
    return insumo.cantidad_actual / linea.cantidad_requerida;
  });

  const minimo = Math.min(...unidadesPosiblesPorInsumo);
  return minimo <= 2 ? "warning" : "disponible";
}

/**
 * Convierte una compra en el empaque comprado (ej. "3 bolsas de 900g") a
 * la unidad base del insumo, y deriva el precio unitario en centavos.
 */
export function convertirCompraAUnidadBase(
  cantidadComprada: number,
  factorConversion: number,
  costoTotalCentavos: number
): { cantidadEnUnidadBase: number; precioUnitarioCentavos: number } {
  const cantidadEnUnidadBase = cantidadComprada * factorConversion;
  const precioUnitarioCentavos = Math.round(costoTotalCentavos / cantidadEnUnidadBase);

  return { cantidadEnUnidadBase, precioUnitarioCentavos };
}
