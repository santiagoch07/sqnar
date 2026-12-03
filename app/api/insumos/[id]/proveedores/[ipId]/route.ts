import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getEmpresaIdFromSession } from "@/lib/auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Params = { params: { id: string; ipId: string } };

// ─── PATCH — marcar como proveedor principal ──────────────────────────────────
// El principal es el que define el costo del insumo en las recetas.
export async function PATCH(request: Request, { params }: Params) {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const body = await request.json().catch(() => null);
  if (!body || body.es_principal !== true) {
    return NextResponse.json({ error: "Solo se admite { es_principal: true }" }, { status: 400 });
  }

  const supabase = getSupabase();
  const { error: rpcError } = await supabase.rpc("marcar_proveedor_principal", {
    p_empresa_id: empresaId,
    p_insumo_id: params.id,
    p_insumo_proveedor_id: params.ipId,
  });

  if (rpcError) {
    const status = rpcError.message.includes("no ") ? 404 : 500;
    return NextResponse.json({ error: rpcError.message }, { status });
  }

  return NextResponse.json({ ok: true });
}

// ─── DELETE — desvincular proveedor del insumo ────────────────────────────────
// Quita la relación insumo ↔ proveedor. El proveedor y su historial de
// precios se conservan.
export async function DELETE(_request: Request, { params }: Params) {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const supabase = getSupabase();

  const { data: insumo, error: insumoError } = await supabase
    .from("insumos")
    .select("id")
    .eq("id", params.id)
    .eq("empresa_id", empresaId)
    .maybeSingle();

  if (insumoError) return NextResponse.json({ error: insumoError.message }, { status: 500 });
  if (!insumo) return NextResponse.json({ error: "Insumo no encontrado" }, { status: 404 });

  const { data: borrado, error: deleteError } = await supabase
    .from("insumo_proveedores")
    .delete()
    .eq("id", params.ipId)
    .eq("insumo_id", params.id)
    .select("id")
    .maybeSingle();

  if (deleteError) return NextResponse.json({ error: deleteError.message }, { status: 500 });
  if (!borrado) return NextResponse.json({ error: "Proveedor no vinculado a este insumo" }, { status: 404 });

  return NextResponse.json({ ok: true });
}
