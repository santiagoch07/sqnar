import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUsuarioActual } from "@/lib/auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Params = { params: { id: string } };

// El ajuste vive en el RPC ajustar_stock_insumo: un solo UPDATE
// (cantidad_actual = cantidad_actual + delta) más el movimiento, en una
// transacción. Antes la app leía, sumaba y escribía, y dos ajustes
// simultáneos se pisaban.
export async function POST(request: Request, { params }: Params) {
  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { id } = params;
  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Body inválido" }, { status: 400 });

  const { cantidadDelta, motivo } = body as { cantidadDelta?: number; motivo?: string };

  if (typeof cantidadDelta !== "number" || Number.isNaN(cantidadDelta) || cantidadDelta === 0) {
    return NextResponse.json({ error: "cantidadDelta inválido" }, { status: 400 });
  }
  if (!motivo?.trim()) {
    return NextResponse.json({ error: "El motivo es requerido" }, { status: 400 });
  }

  const supabase = getSupabase();
  const { data, error: rpcError } = await supabase.rpc("ajustar_stock_insumo", {
    p_empresa_id: usuario.empresa_id,
    p_insumo_id: id,
    p_delta: cantidadDelta,
    p_motivo: motivo.trim(),
    p_usuario_id: usuario.id,
  });

  if (rpcError) {
    const status = rpcError.message.includes("no encontrado") ? 404 : 500;
    return NextResponse.json({ error: rpcError.message }, { status });
  }

  return NextResponse.json(data);
}
