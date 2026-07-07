import { NextResponse } from "next/server";
import { requireRol, getUsuarioActual } from "@/lib/auth-server";
import { getSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Params = { params: { id: string } };

export async function PUT(request: Request, { params }: Params) {
  const authError = await requireRol(["dueno"]);
  if (authError) return authError;

  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const supabase = getSupabase();
  const { id } = params;
  const empresaId = usuario.empresa_id;

  const body = await request.json();
  const nombre = (body.nombre ?? "").trim();
  const unidadNueva = body.unidad;

  if (!nombre) return NextResponse.json({ error: "El nombre es requerido" }, { status: 400 });

  // Verify ownership
  const { data: insumo, error: eGet } = await supabase
    .from("insumos")
    .select("id, unidad")
    .eq("id", id)
    .eq("empresa_id", empresaId)
    .single();

  if (eGet || !insumo) return NextResponse.json({ error: "Insumo no encontrado" }, { status: 404 });

  // If trying to change unidad, check for existing compras
  if (unidadNueva && unidadNueva !== insumo.unidad) {
    const { data: comprasExistentes } = await supabase
      .from("compras")
      .select("id")
      .eq("insumo_id", id)
      .limit(1);

    if (comprasExistentes && comprasExistentes.length > 0) {
      return NextResponse.json(
        { error: "No se puede cambiar la unidad porque este insumo ya tiene compras registradas" },
        { status: 409 }
      );
    }
  }

  const updates: Record<string, string> = { nombre };
  if (unidadNueva && ["g", "ml", "pza"].includes(unidadNueva)) {
    updates.unidad = unidadNueva;
  }

  const { data, error } = await supabase
    .from("insumos")
    .update(updates)
    .eq("id", id)
    .eq("empresa_id", empresaId)
    .select("id, nombre, unidad")
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ error: "Ya existe un insumo con ese nombre" }, { status: 409 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data);
}

export async function DELETE(_request: Request, { params }: Params) {
  const authError = await requireRol(["dueno"]);
  if (authError) return authError;

  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const supabase = getSupabase();
  const { id } = params;
  const empresaId = usuario.empresa_id;

  // Verify ownership
  const { data: insumo } = await supabase
    .from("insumos")
    .select("id")
    .eq("id", id)
    .eq("empresa_id", empresaId)
    .single();

  if (!insumo) return NextResponse.json({ error: "Insumo no encontrado" }, { status: 404 });

  // Check for dependencies
  const [{ data: compras }, { data: recetas }] = await Promise.all([
    supabase.from("compras").select("id").eq("insumo_id", id).limit(1),
    supabase.from("producto_insumos").select("id").eq("insumo_id", id).limit(1),
  ]);

  if ((compras && compras.length > 0) || (recetas && recetas.length > 0)) {
    return NextResponse.json(
      { error: "Este insumo tiene compras o recetas asociadas" },
      { status: 409 }
    );
  }

  const { error } = await supabase
    .from("insumos")
    .delete()
    .eq("id", id)
    .eq("empresa_id", empresaId);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
