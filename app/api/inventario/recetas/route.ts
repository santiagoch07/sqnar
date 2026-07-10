import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getEmpresaIdFromSession } from "@/lib/auth-server";
import { calcularCostoReceta, calcularEstadoProducto } from "@/lib/inventario";
import type { Producto, ProductoInsumo, Insumo, InsumoProveedor } from "@/lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const supabase = getSupabase();

  const { data: productos, error: productosError } = await supabase
    .from("productos")
    .select("*")
    .eq("empresa_id", empresaId);

  if (productosError) {
    return NextResponse.json({ error: productosError.message }, { status: 500 });
  }
  if (!productos || productos.length === 0) return NextResponse.json([]);

  const productoIds = productos.map((p) => p.id);

  const { data: recetaRows, error: recetaError } = await supabase
    .from("producto_insumos")
    .select("*")
    .in("producto_id", productoIds);

  if (recetaError) return NextResponse.json({ error: recetaError.message }, { status: 500 });
  if (!recetaRows || recetaRows.length === 0) return NextResponse.json([]);

  const insumoIds = Array.from(new Set(recetaRows.map((r) => r.insumo_id)));

  const [{ data: insumos, error: insumosError }, { data: insumoProveedores, error: ipError }] =
    await Promise.all([
      supabase.from("insumos").select("*").in("id", insumoIds),
      supabase.from("insumo_proveedores").select("*").in("insumo_id", insumoIds),
    ]);

  if (insumosError) return NextResponse.json({ error: insumosError.message }, { status: 500 });
  if (ipError) return NextResponse.json({ error: ipError.message }, { status: 500 });

  const insumosList = (insumos ?? []) as Insumo[];
  const insumoProveedoresList = (insumoProveedores ?? []) as InsumoProveedor[];
  const recetaList = recetaRows as ProductoInsumo[];

  const productosConReceta = (productos as Producto[]).flatMap((producto) => {
    const receta = recetaList.filter((r) => r.producto_id === producto.id);
    if (receta.length === 0) return [];

    const { costoCentavos, insumosSinPrecio } = calcularCostoReceta(
      receta,
      insumosList,
      insumoProveedoresList
    );
    const estado = calcularEstadoProducto(producto, receta, insumosList);

    const recetaDetalle = receta.map((linea) => {
      const insumo = insumosList.find((i) => i.id === linea.insumo_id);
      return {
        insumo_id: linea.insumo_id,
        nombre: insumo?.nombre ?? null,
        unidad_medida: insumo?.unidad_medida ?? null,
        cantidad_requerida: linea.cantidad_requerida,
        cantidad_actual: insumo?.cantidad_actual ?? null,
      };
    });

    return [
      {
        producto_id: producto.id,
        nombre: producto.nombre,
        disponible: producto.disponible,
        receta: recetaDetalle,
        costoCentavos,
        insumosSinPrecio,
        estado,
      },
    ];
  });

  return NextResponse.json(productosConReceta);
}
