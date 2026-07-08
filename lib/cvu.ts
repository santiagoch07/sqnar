import { getSupabase } from "./supabase";

/**
 * Returns the effective cost for a product: CVU from recipe if available,
 * otherwise the manually entered cost. Also returns recipe metadata.
 */
export function getCostoEfectivo(
  productoId: string,
  costoManual: number,
  cvuMap: Map<string, CVUResult>
): { costo: number; tiene_receta: boolean; cvu_completo: boolean } {
  const cvu = cvuMap.get(productoId);
  if (cvu?.tiene_receta && cvu.cvu !== null) {
    return { costo: cvu.cvu, tiene_receta: true, cvu_completo: cvu.completo };
  }
  return { costo: costoManual, tiene_receta: cvu?.tiene_receta ?? false, cvu_completo: false };
}

export type CVUResult = {
  tiene_receta: boolean;
  cvu: number | null;
  completo: boolean;
  detalle: {
    insumo_id: string;
    nombre: string;
    unidad: string;
    cantidad_usada: number;
    precio_unitario: number | null;
    costo: number | null;
  }[];
};

const EMPTY_RESULT: CVUResult = {
  tiene_receta: false,
  cvu: null,
  completo: false,
  detalle: [],
};

export async function calcularCVU(
  productoId: string,
  empresaId: string
): Promise<CVUResult> {
  const batch = await calcularCVUBatch([productoId], empresaId);
  return batch.get(productoId) ?? EMPTY_RESULT;
}

export async function calcularCVUBatch(
  productoIds: string[],
  empresaId: string
): Promise<Map<string, CVUResult>> {
  if (productoIds.length === 0) return new Map();

  const supabase = getSupabase();

  // Step 1: Get recipe items for all products
  const { data: recetaItems } = await supabase
    .from("producto_insumos")
    .select("producto_id, insumo_id, cantidad_usada")
    .in("producto_id", productoIds)
    .eq("empresa_id", empresaId);

  // Initialize all products as "no recipe"
  const resultMap = new Map<string, CVUResult>(
    productoIds.map((id): [string, CVUResult] => [id, { ...EMPTY_RESULT }])
  );

  if (!recetaItems || recetaItems.length === 0) return resultMap;

  // Step 2: Collect unique insumo IDs
  const insumoIds = Array.from(new Set(recetaItems.map((r) => r.insumo_id)));

  // Step 3: Fetch insumo details and their latest compras in parallel
  const [{ data: insumosData }, { data: comprasData }] = await Promise.all([
    supabase.from("insumos").select("id, nombre, unidad").in("id", insumoIds),
    supabase
      .from("compras")
      .select("insumo_id, precio_total, cantidad")
      .in("insumo_id", insumoIds)
      .eq("empresa_id", empresaId)
      .order("fecha", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);

  // Build helper maps
  const insumosMap = new Map<string, { nombre: string; unidad: string }>(
    (insumosData ?? []).map((i): [string, { nombre: string; unidad: string }] => [
      i.id,
      { nombre: i.nombre, unidad: i.unidad },
    ])
  );

  // First compra per insumo_id is the most recent (already sorted DESC)
  const latestCompra = new Map<string, { precio_total: number; cantidad: number }>();
  for (const c of comprasData ?? []) {
    if (!latestCompra.has(c.insumo_id)) {
      latestCompra.set(c.insumo_id, {
        precio_total: c.precio_total,
        cantidad: c.cantidad,
      });
    }
  }

  // Step 4: Group recipe items by producto_id
  type RecetaRow = { producto_id: string; insumo_id: string; cantidad_usada: number };
  const byProducto = new Map<string, RecetaRow[]>();
  for (const item of recetaItems) {
    if (!byProducto.has(item.producto_id)) byProducto.set(item.producto_id, []);
    byProducto.get(item.producto_id)!.push(item);
  }

  // Step 5: Compute CVU per product
  for (const [productoId, items] of Array.from(byProducto.entries())) {
    let totalCentavos = 0;
    let completo = true;
    const detalle: CVUResult["detalle"] = [];

    for (const item of items) {
      const ins = insumosMap.get(item.insumo_id) ?? { nombre: "—", unidad: "?" };
      const compra = latestCompra.get(item.insumo_id);
      const precio_unitario =
        compra && compra.cantidad > 0 ? compra.precio_total / compra.cantidad : null;
      const costo =
        precio_unitario !== null ? item.cantidad_usada * precio_unitario : null;

      if (precio_unitario === null) completo = false;
      if (costo !== null) totalCentavos += costo;

      detalle.push({
        insumo_id: item.insumo_id,
        nombre: ins.nombre,
        unidad: ins.unidad,
        cantidad_usada: item.cantidad_usada,
        precio_unitario,
        costo,
      });
    }

    resultMap.set(productoId, {
      tiene_receta: true,
      cvu: completo ? Math.round(totalCentavos) : null,
      completo,
      detalle,
    });
  }

  return resultMap;
}
