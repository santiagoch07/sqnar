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

  const costoSinRedondear = receta.reduce((total, linea) => {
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

  // El precio por unidad base trae decimales; el costo del producto se
  // redondea a centavos enteros hasta aquí, al final de la suma.
  return { costoCentavos: Math.round(costoSinRedondear), insumosSinPrecio };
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

/** Unidades base permitidas para un insumo. Todo precio y toda receta se expresan en ellas. */
export const UNIDADES_BASE = ["g", "ml", "pza"] as const;
export type UnidadBase = (typeof UNIDADES_BASE)[number];

export function esUnidadBase(valor: unknown): valor is UnidadBase {
  return typeof valor === "string" && (UNIDADES_BASE as readonly string[]).includes(valor);
}

/** Redondea a 6 decimales — la precisión con la que se guarda un precio por unidad base. */
export function redondear6(valor: number): number {
  return Math.round(valor * 1e6) / 1e6;
}

/**
 * Convierte una compra en el empaque comprado (ej. "3 bolsas de 900g") a
 * la unidad base del insumo, y deriva el precio unitario en centavos.
 *
 * El precio NO se redondea a centavos enteros: leche a $25/L son 2.5
 * centavos/ml, y guardarlo como 3 infla el costo 20%. Se conservan 6
 * decimales y solo se redondea al presentar.
 */
export function convertirCompraAUnidadBase(
  cantidadComprada: number,
  factorConversion: number,
  costoTotalCentavos: number
): { cantidadEnUnidadBase: number; precioUnitarioCentavos: number } {
  const cantidadEnUnidadBase = cantidadComprada * factorConversion;
  const precioUnitarioCentavos = redondear6(costoTotalCentavos / cantidadEnUnidadBase);

  return { cantidadEnUnidadBase, precioUnitarioCentavos };
}

/**
 * Lleva un precio por unidad base a la unidad en que la gente compra:
 * g → kg, ml → L. Cualquier otra unidad se deja igual.
 */
export function precioEnUnidadComercial(
  precioCentavosPorUnidadBase: number,
  unidadMedida: string
): { precioCentavos: number; unidad: string } {
  if (unidadMedida === "g") return { precioCentavos: precioCentavosPorUnidadBase * 1000, unidad: "kg" };
  if (unidadMedida === "ml") return { precioCentavos: precioCentavosPorUnidadBase * 1000, unidad: "L" };
  return { precioCentavos: precioCentavosPorUnidadBase, unidad: unidadMedida };
}

/**
 * La presentación "de mostrador" de cada unidad base: 1 kg, 1 L o 1 pza.
 * Sirve como opción por defecto al capturar un precio o una compra.
 */
export function presentacionComercial(unidadMedida: string): { nombre: string; factor: number } {
  if (unidadMedida === "g") return { nombre: "Kilo (1 kg)", factor: 1000 };
  if (unidadMedida === "ml") return { nombre: "Litro (1 L)", factor: 1000 };
  if (unidadMedida === "pza") return { nombre: "Pieza", factor: 1 };
  return { nombre: `1 ${unidadMedida}`, factor: 1 };
}
