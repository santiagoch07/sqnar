import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { pesosToCentavos } from "@/lib/format";
import { getEmpresaIdFromSession } from "@/lib/auth-server";
import { calcularCostoReceta } from "@/lib/inventario";
import type { Insumo, InsumoProveedor, ProductoInsumo } from "@/lib/types";

type Params = { params: { id: string } };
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

export async function PATCH(request: Request, { params }: Params) {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const supabase = getSupabase();
  const { id } = params;
  const body = await request.json();

  const { data: existing, error: fetchError } = await supabase
    .from("productos")
    .select("id")
    .eq("id", id)
    .eq("empresa_id", empresaId)
    .maybeSingle();

  if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });
  if (!existing) {
    return NextResponse.json({ error: "Producto no encontrado" }, { status: 404 });
  }

  const updates: Record<string, unknown> = {};
  if (body.nombre !== undefined) updates.nombre = body.nombre.trim();
  if (body.precio_pesos !== undefined) updates.precio = pesosToCentavos(body.precio_pesos);
  if (body.categoria_id !== undefined) updates.categoria_id = body.categoria_id;
  if (body.disponible !== undefined) updates.disponible = body.disponible;

  // receta es opcional en el body: el toggle rápido de "disponible" desde
  // la tabla no la manda, y en ese caso no se toca costo ni producto_insumos.
  let recetaLimpia: RecetaInput[] | null = null;
  if (body.receta !== undefined) {
    recetaLimpia = validarReceta(body.receta);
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

    const recetaParaCosto = recetaLimpia.map((l) => ({
      id: "",
      producto_id: id,
      insumo_id: l.insumo_id,
      cantidad_requerida: l.cantidad_requerida,
      created_at: "",
    })) as ProductoInsumo[];

    const { costoCentavos } = calcularCostoReceta(
      recetaParaCosto,
      insumosDb as Insumo[],
      (insumoProveedoresDb ?? []) as InsumoProveedor[]
    );

    updates.costo = costoCentavos;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Sin campos para actualizar" }, { status: 400 });
  }

  const { data, error: dbError } = await supabase
    .from("productos")
    .update(updates)
    .eq("id", id)
    .eq("empresa_id", empresaId)
    .select("*, categoria:categorias(id, nombre)")
    .single();

  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });

  if (recetaLimpia) {
    const { data: existentes, error: existentesError } = await supabase
      .from("producto_insumos")
      .select("id, insumo_id, cantidad_requerida")
      .eq("producto_id", id);

    if (existentesError) return NextResponse.json({ error: existentesError.message }, { status: 500 });

    const existentesMap = new Map((existentes ?? []).map((r) => [r.insumo_id, r]));
    const nuevosIds = new Set(recetaLimpia.map((l) => l.insumo_id));

    const aBorrar = (existentes ?? [])
      .filter((r) => !nuevosIds.has(r.insumo_id))
      .map((r) => r.id);
    const aInsertar = recetaLimpia.filter((l) => !existentesMap.has(l.insumo_id));
    const aActualizar = recetaLimpia.filter((l) => {
      const actual = existentesMap.get(l.insumo_id);
      return actual && actual.cantidad_requerida !== l.cantidad_requerida;
    });

    if (aBorrar.length > 0) {
      const { error: borrarError } = await supabase.from("producto_insumos").delete().in("id", aBorrar);
      if (borrarError) return NextResponse.json({ error: borrarError.message }, { status: 500 });
    }

    if (aInsertar.length > 0) {
      const { error: insertarError } = await supabase.from("producto_insumos").insert(
        aInsertar.map((l) => ({
          producto_id: id,
          insumo_id: l.insumo_id,
          cantidad_requerida: l.cantidad_requerida,
        }))
      );
      if (insertarError) return NextResponse.json({ error: insertarError.message }, { status: 500 });
    }

    for (const l of aActualizar) {
      const { error: actualizarError } = await supabase
        .from("producto_insumos")
        .update({ cantidad_requerida: l.cantidad_requerida })
        .eq("producto_id", id)
        .eq("insumo_id", l.insumo_id);
      if (actualizarError) return NextResponse.json({ error: actualizarError.message }, { status: 500 });
    }
  }

  const recetaFinal = recetaLimpia
    ? (await supabase.from("producto_insumos").select("*").eq("producto_id", id)).data
    : null;

  const { categoria, ...rest } = data as typeof data & { categoria: CategoriaEmbed };
  return NextResponse.json({
    ...rest,
    categoria_nombre: categoria?.nombre ?? null,
    ...(recetaFinal ? { receta: recetaFinal } : {}),
  });
}

export async function DELETE(_request: Request, { params }: Params) {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const supabase = getSupabase();
  const { id } = params;

  const { data: existing, error: fetchError } = await supabase
    .from("productos")
    .select("id")
    .eq("id", id)
    .eq("empresa_id", empresaId)
    .maybeSingle();

  if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });
  if (!existing) {
    return NextResponse.json({ error: "Producto no encontrado" }, { status: 404 });
  }

  const { error: dbError } = await supabase
    .from("productos")
    .delete()
    .eq("id", id)
    .eq("empresa_id", empresaId);

  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });

  return new NextResponse(null, { status: 204 });
}
