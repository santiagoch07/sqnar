import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { pesosToCentavos } from "@/lib/format";
import { getEmpresaIdFromSession } from "@/lib/auth-server";
import { calcularCostoReceta, calcularEstadoProducto } from "@/lib/inventario";
import type { Insumo, InsumoProveedor, ProductoInsumo, Producto } from "@/lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type CategoriaEmbed = { id: string; nombre: string } | null;
type RecetaInput = { insumo_id: string; cantidad_requerida: number };

function validarReceta(receta: unknown): RecetaInput[] | null {
  if (!Array.isArray(receta) || receta.length === 0) return null;
  const limpia: RecetaInput[] = [];
  for (const linea of receta) {
    if (
      !linea ||
      typeof linea.insumo_id !== "string" ||
      !linea.insumo_id.trim() ||
      typeof linea.cantidad_requerida !== "number" ||
      linea.cantidad_requerida <= 0
    ) {
      return null;
    }
    limpia.push({ insumo_id: linea.insumo_id, cantidad_requerida: linea.cantidad_requerida });
  }
  return limpia;
}

export async function GET() {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const supabase = getSupabase();
  const { data, error: dbError } = await supabase
    .from("productos")
    .select("*, categoria:categorias(id, nombre)")
    .eq("empresa_id", empresaId)
    .order("nombre", { ascending: true });

  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });

  const productosBase = data ?? [];
  const productoIds = productosBase.map((p) => p.id);

  let recetaRows: ProductoInsumo[] = [];
  let insumosList: Insumo[] = [];

  if (productoIds.length > 0) {
    const { data: receta, error: recetaError } = await supabase
      .from("producto_insumos")
      .select("*")
      .in("producto_id", productoIds);

    if (recetaError) return NextResponse.json({ error: recetaError.message }, { status: 500 });
    recetaRows = (receta ?? []) as ProductoInsumo[];

    const insumoIds = Array.from(new Set(recetaRows.map((r) => r.insumo_id)));

    if (insumoIds.length > 0) {
      const { data: insumos, error: insumosError } = await supabase
        .from("insumos")
        .select("*")
        .in("id", insumoIds);

      if (insumosError) return NextResponse.json({ error: insumosError.message }, { status: 500 });
      insumosList = (insumos ?? []) as Insumo[];
    }
  }

  const productos = productosBase.map(({ categoria, ...p }) => {
    const producto = { ...p, categoria_nombre: (categoria as CategoriaEmbed)?.nombre ?? null } as Producto;
    const receta = recetaRows.filter((r) => r.producto_id === producto.id);
    const estado = calcularEstadoProducto(producto, receta, insumosList);

    const recetaDetalle = receta.map((linea) => {
      const insumo = insumosList.find((i) => i.id === linea.insumo_id);
      return {
        insumo_id: linea.insumo_id,
        nombre: insumo?.nombre ?? null,
        unidad_medida: insumo?.unidad_medida ?? null,
        cantidad_requerida: linea.cantidad_requerida,
      };
    });

    return { ...producto, estado, receta: recetaDetalle };
  });

  return NextResponse.json(productos);
}

export async function POST(request: Request) {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const supabase = getSupabase();
  const body = await request.json();
  const { nombre, precio_pesos, categoria_id, disponible = true, receta } = body;

  if (!nombre?.trim()) {
    return NextResponse.json({ error: "El nombre es requerido" }, { status: 400 });
  }
  if (typeof precio_pesos !== "number" || precio_pesos < 0) {
    return NextResponse.json({ error: "Precio inválido" }, { status: 400 });
  }

  const recetaLimpia = validarReceta(receta);
  if (!recetaLimpia) {
    return NextResponse.json(
      { error: "Agrega al menos un insumo a la receta, con cantidad válida" },
      { status: 400 }
    );
  }

  const insumoIds = Array.from(new Set(recetaLimpia.map((l) => l.insumo_id)));

  const { data: insumosDb, error: insumosError } = await supabase
    .from("insumos")
    .select("*")
    .eq("empresa_id", empresaId)
    .in("id", insumoIds);

  if (insumosError) return NextResponse.json({ error: insumosError.message }, { status: 500 });
  if (!insumosDb || insumosDb.length !== insumoIds.length) {
    return NextResponse.json({ error: "Algún insumo de la receta no es válido" }, { status: 400 });
  }

  const { data: insumoProveedoresDb, error: ipError } = await supabase
    .from("insumo_proveedores")
    .select("*")
    .in("insumo_id", insumoIds);

  if (ipError) return NextResponse.json({ error: ipError.message }, { status: 500 });

  // costo se calcula server-side a partir de la receta — nunca se acepta del cliente
  const recetaParaCosto = recetaLimpia.map((l) => ({
    id: "",
    producto_id: "",
    insumo_id: l.insumo_id,
    cantidad_requerida: l.cantidad_requerida,
    created_at: "",
  })) as ProductoInsumo[];

  const { costoCentavos } = calcularCostoReceta(
    recetaParaCosto,
    insumosDb as Insumo[],
    (insumoProveedoresDb ?? []) as InsumoProveedor[]
  );

  const { data: producto, error: productoError } = await supabase
    .from("productos")
    .insert({
      nombre: nombre.trim(),
      precio: pesosToCentavos(precio_pesos),
      costo: costoCentavos,
      categoria_id: categoria_id ?? null,
      disponible,
      empresa_id: empresaId,
    })
    .select("*, categoria:categorias(id, nombre)")
    .single();

  if (productoError) return NextResponse.json({ error: productoError.message }, { status: 500 });

  const { data: recetaInsertada, error: recetaInsertError } = await supabase
    .from("producto_insumos")
    .insert(
      recetaLimpia.map((l) => ({
        producto_id: producto.id,
        insumo_id: l.insumo_id,
        cantidad_requerida: l.cantidad_requerida,
      }))
    )
    .select();

  if (recetaInsertError) {
    // Rollback manual: limpiar producto huérfano
    await supabase.from("productos").delete().eq("id", producto.id);
    return NextResponse.json({ error: recetaInsertError.message }, { status: 500 });
  }

  const { categoria, ...rest } = producto as typeof producto & { categoria: CategoriaEmbed };
  return NextResponse.json(
    { ...rest, categoria_nombre: categoria?.nombre ?? null, receta: recetaInsertada },
    { status: 201 }
  );
}
