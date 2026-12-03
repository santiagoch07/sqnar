import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getEmpresaIdFromSession } from "@/lib/auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Params = { params: { id: string } };

type EmpaqueInput = { nombre: string; factor_conversion: number };

// ─── PATCH /api/insumos/[id] ──────────────────────────────────────────────────
// Edita nombre, punto de reorden y (opcional) reemplaza las presentaciones.
// La unidad base NO se puede cambiar: recetas, stock y precios ya están
// expresados en ella.
export async function PATCH(request: Request, { params }: Params) {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Body inválido" }, { status: 400 });

  const { nombre, punto_reorden, empaques } = body as {
    nombre?: string;
    punto_reorden?: number;
    empaques?: EmpaqueInput[];
  };

  const updates: Record<string, unknown> = {};

  if (nombre !== undefined) {
    if (!nombre.trim()) return NextResponse.json({ error: "El nombre es requerido" }, { status: 400 });
    updates.nombre = nombre.trim();
  }
  if (punto_reorden !== undefined) {
    if (typeof punto_reorden !== "number" || Number.isNaN(punto_reorden) || punto_reorden < 0) {
      return NextResponse.json({ error: "El punto de reorden no puede ser negativo" }, { status: 400 });
    }
    updates.punto_reorden = punto_reorden;
  }
  if (empaques !== undefined) {
    for (const emp of empaques) {
      if (!emp.nombre?.trim()) {
        return NextResponse.json({ error: "Cada presentación debe tener nombre" }, { status: 400 });
      }
      if (typeof emp.factor_conversion !== "number" || !(emp.factor_conversion > 0)) {
        return NextResponse.json(
          { error: `El contenido de "${emp.nombre}" debe ser mayor a 0` },
          { status: 400 }
        );
      }
    }
  }

  const supabase = getSupabase();
  const { id } = params;

  const { data: insumo, error: updateError } = await supabase
    .from("insumos")
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("empresa_id", empresaId)
    .select()
    .maybeSingle();

  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 });
  if (!insumo) return NextResponse.json({ error: "Insumo no encontrado" }, { status: 404 });

  if (empaques !== undefined) {
    const { error: delError } = await supabase.from("empaques_insumo").delete().eq("insumo_id", id);
    if (delError) return NextResponse.json({ error: delError.message }, { status: 500 });

    if (empaques.length > 0) {
      const { error: insError } = await supabase.from("empaques_insumo").insert(
        empaques.map((emp) => ({
          insumo_id: id,
          nombre: emp.nombre.trim(),
          factor_conversion: emp.factor_conversion,
        }))
      );
      if (insError) return NextResponse.json({ error: insError.message }, { status: 500 });
    }
  }

  return NextResponse.json(insumo);
}

// ─── DELETE /api/insumos/[id] ─────────────────────────────────────────────────
// No se borra un insumo que está en una receta o que ya tiene compras:
// se perdería el costo de productos y el historial de lo que se pagó.
export async function DELETE(_request: Request, { params }: Params) {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const supabase = getSupabase();
  const { id } = params;

  const { data: insumo, error: fetchError } = await supabase
    .from("insumos")
    .select("id")
    .eq("id", id)
    .eq("empresa_id", empresaId)
    .maybeSingle();

  if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });
  if (!insumo) return NextResponse.json({ error: "Insumo no encontrado" }, { status: 404 });

  const [recetas, compras] = await Promise.all([
    supabase.from("producto_insumos").select("id", { count: "exact", head: true }).eq("insumo_id", id),
    supabase.from("compras_insumos").select("id", { count: "exact", head: true }).eq("insumo_id", id),
  ]);

  if (recetas.error) return NextResponse.json({ error: recetas.error.message }, { status: 500 });
  if (compras.error) return NextResponse.json({ error: compras.error.message }, { status: 500 });

  if ((recetas.count ?? 0) > 0) {
    return NextResponse.json(
      { error: `Este insumo está en ${recetas.count} receta(s). Quítalo de las recetas antes de eliminarlo.` },
      { status: 409 }
    );
  }
  if ((compras.count ?? 0) > 0) {
    return NextResponse.json(
      { error: "Este insumo ya tiene compras registradas y no se puede eliminar." },
      { status: 409 }
    );
  }

  const { error: deleteError } = await supabase
    .from("insumos")
    .delete()
    .eq("id", id)
    .eq("empresa_id", empresaId);

  if (deleteError) return NextResponse.json({ error: deleteError.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
