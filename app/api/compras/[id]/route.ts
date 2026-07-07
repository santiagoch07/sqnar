import { NextResponse } from "next/server";
import { requireRol, getUsuarioActual } from "@/lib/auth-server";
import { getSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Params = { params: { id: string } };

export async function DELETE(_request: Request, { params }: Params) {
  const authError = await requireRol(["dueno"]);
  if (authError) return authError;

  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const supabase = getSupabase();
  const { id } = params;
  const empresaId = usuario.empresa_id;

  const { error } = await supabase
    .from("compras")
    .delete()
    .eq("id", id)
    .eq("empresa_id", empresaId);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
