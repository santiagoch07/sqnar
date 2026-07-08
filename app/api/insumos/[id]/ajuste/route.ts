import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUsuarioActual } from "@/lib/auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Params = { params: { id: string } };

export async function POST(request: Request, { params }: Params) {
  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { id } = params;
  const body = await request.json();
  const { cantidadDelta, motivo } = body;

  if (typeof cantidadDelta !== "number" || cantidadDelta === 0) {
    return NextResponse.json({ error: "cantidadDelta inválido" }, { status: 400 });
  }
  if (!motivo?.trim()) {
    return NextResponse.json({ error: "El motivo es requerido" }, { status: 400 });
  }

  const supabase = getSupabase();

  const { data: existing, error: fetchError } = await supabase
    .from("insumos")
    .select("id, cantidad_actual")
    .eq("id", id)
    .eq("empresa_id", usuario.empresa_id)
    .maybeSingle();

  if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });
  if (!existing) return NextResponse.json({ error: "Insumo no encontrado" }, { status: 404 });

  const nuevaCantidad = existing.cantidad_actual + cantidadDelta;

  const { data: updated, error: updateError } = await supabase
    .from("insumos")
    .update({ cantidad_actual: nuevaCantidad, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("empresa_id", usuario.empresa_id)
    .select()
    .single();

  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 });

  const { error: movError } = await supabase.from("movimientos_inventario").insert({
    insumo_id: id,
    tipo: "ajuste_manual",
    cantidad: cantidadDelta,
    referencia: motivo.trim(),
    usuario_id: usuario.id,
  });

  if (movError) return NextResponse.json({ error: movError.message }, { status: 500 });

  return NextResponse.json(updated);
}
