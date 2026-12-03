import { getSupabase } from "./supabase";
import { calcularCostoReceta } from "./inventario";
import type { Insumo, InsumoProveedor, ProductoInsumo } from "./types";

/**
 * CVU (costo variable unitario) de un producto, calculado EN VIVO desde su
 * receta y el precio vigente del proveedor principal de cada insumo.
 *
 * productos.costo guarda el costo de la receta al momento en que se guardó
 * el producto; si después sube la leche, ese número queda viejo. Finanzas
 * usa este cálculo para que margen y punto de equilibrio reflejen los
 * precios de hoy.
 */
export type CVUResult = {
  tiene_receta: boolean;
  /** Centavos enteros. null si la receta está incompleta. */
  cvu: number | null;
  /** false si algún insumo de la receta no tiene proveedor principal con precio. */
  completo: boolean;
  insumos_sin_precio: string[];
};

const SIN_RECETA: CVUResult = {
  tiene_receta: false,
  cvu: null,
  completo: false,
  insumos_sin_precio: [],
};

/**
 * Costo a usar para un producto: el CVU en vivo si su receta está completa;
 * si no, el costo guardado en productos.costo.
 */
export function getCostoEfectivo(
  productoId: string,
  costoGuardado: number,
  cvuMap: Map<string, CVUResult>
): { costo: number; tiene_receta: boolean; cvu_completo: boolean } {
  const cvu = cvuMap.get(productoId);
  if (cvu?.tiene_receta && cvu.cvu !== null) {
    return { costo: cvu.cvu, tiene_receta: true, cvu_completo: cvu.completo };
  }
  return { costo: costoGuardado, tiene_receta: cvu?.tiene_receta ?? false, cvu_completo: false };
}

/** Parte pura del cálculo: sin base de datos, para poder probarla. */
export function construirCVU(
  productoIds: string[],
  receta: ProductoInsumo[],
  insumos: Insumo[],
  insumoProveedores: InsumoProveedor[]
): Map<string, CVUResult> {
  const resultado = new Map<string, CVUResult>();

  for (const productoId of productoIds) {
    const lineas = receta.filter((r) => r.producto_id === productoId);
    if (lineas.length === 0) {
      resultado.set(productoId, { ...SIN_RECETA });
      continue;
    }

    const { costoCentavos, insumosSinPrecio } = calcularCostoReceta(lineas, insumos, insumoProveedores);

    // Un proveedor principal con precio 0 tampoco sirve para costear.
    const sinPrecio = [...insumosSinPrecio];
    for (const linea of lineas) {
      const principal = insumoProveedores.find((ip) => ip.insumo_id === linea.insumo_id && ip.es_principal);
      if (principal && !(principal.precio_actual_centavos > 0)) {
        const insumo = insumos.find((i) => i.id === linea.insumo_id);
        sinPrecio.push(insumo?.nombre ?? linea.insumo_id);
      }
    }

    const completo = sinPrecio.length === 0;
    resultado.set(productoId, {
      tiene_receta: true,
      cvu: completo ? costoCentavos : null,
      completo,
      insumos_sin_precio: sinPrecio,
    });
  }

  return resultado;
}

export async function calcularCVU(productoId: string, empresaId: string): Promise<CVUResult> {
  const batch = await calcularCVUBatch([productoId], empresaId);
  return batch.get(productoId) ?? { ...SIN_RECETA };
}

/**
 * CVU de varios productos en tres consultas. Si alguna consulta falla, los
 * productos se reportan como "sin receta" y quien llama cae al costo
 * guardado: Finanzas sigue funcionando en vez de tronar.
 */
export async function calcularCVUBatch(
  productoIds: string[],
  empresaId: string
): Promise<Map<string, CVUResult>> {
  const sinReceta = () =>
    new Map<string, CVUResult>(productoIds.map((id): [string, CVUResult] => [id, { ...SIN_RECETA }]));

  if (productoIds.length === 0) return new Map();

  const supabase = getSupabase();

  // producto_insumos e insumo_proveedores no tienen empresa_id: el
  // aislamiento se hereda de productos e insumos, así que primero se
  // confirma que los productos pedidos son de esta empresa.
  const { data: propios, error: productosError } = await supabase
    .from("productos")
    .select("id")
    .eq("empresa_id", empresaId)
    .in("id", productoIds);

  if (productosError) {
    console.error("[cvu] productos:", productosError.message);
    return sinReceta();
  }

  const idsPropios = (propios ?? []).map((p) => p.id as string);
  if (idsPropios.length === 0) return sinReceta();

  const { data: recetaRows, error: recetaError } = await supabase
    .from("producto_insumos")
    .select("*")
    .in("producto_id", idsPropios);

  if (recetaError) {
    console.error("[cvu] producto_insumos:", recetaError.message);
    return sinReceta();
  }

  const receta = (recetaRows ?? []) as ProductoInsumo[];
  if (receta.length === 0) return sinReceta();

  const insumoIds = Array.from(new Set(receta.map((r) => r.insumo_id)));

  const [{ data: insumos, error: insumosError }, { data: ips, error: ipError }] = await Promise.all([
    supabase.from("insumos").select("*").eq("empresa_id", empresaId).in("id", insumoIds),
    supabase.from("insumo_proveedores").select("*").in("insumo_id", insumoIds),
  ]);

  if (insumosError || ipError) {
    console.error("[cvu] insumos/proveedores:", insumosError?.message ?? ipError?.message);
    return sinReceta();
  }

  const resultado = sinReceta();
  const calculado = construirCVU(
    idsPropios,
    receta,
    (insumos ?? []) as Insumo[],
    (ips ?? []) as InsumoProveedor[]
  );
  calculado.forEach((valor, id) => resultado.set(id, valor));

  return resultado;
}
