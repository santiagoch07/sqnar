import { NextResponse } from "next/server";
import { requireRol, getUsuarioActual } from "@/lib/auth-server";
import { getSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const authError = await requireRol(["dueno"]);
  if (authError) return authError;

  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("compras")
    .select("proveedor")
    .eq("empresa_id", usuario.empresa_id)
    .not("proveedor", "is", null);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const proveedores = Array.from(
    new Set((data ?? []).map((r) => r.proveedor).filter(Boolean) as string[])
  ).sort();

  return NextResponse.json(proveedores);
}
