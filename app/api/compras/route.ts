import { NextResponse } from "next/server";
import { requireRol, getUsuarioActual } from "@/lib/auth-server";
import { getSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const METODOS_PAGO = ["efectivo", "transferencia", "tarjeta", "credito"];

export async function GET() {
  const authError = await requireRol(["dueno"]);
  if (authError) return authError;

  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("compras")
    .select(`
      id, insumo_id, cantidad, precio_total, fecha, created_at,
      proveedor, metodo_pago,
      insumo:insumos(nombre, unidad)
    `)
    .eq("empresa_id", usuario.empresa_id)
    .order("fecha", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json(data ?? []);
}

export async function POST(request: Request) {
  const authError = await requireRol(["dueno"]);
  if (authError) return authError;

  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = await request.json();
  const { insumo_id, cantidad, precio_total, fecha } = body;
  const proveedor = (body.proveedor ?? "").trim() || null;
  const metodo_pago = body.metodo_pago ?? "efectivo";

  if (!insumo_id || !fecha) {
    return NextResponse.json({ error: "insumo_id y fecha son requeridos" }, { status: 400 });
  }
  if (typeof cantidad !== "number" || cantidad <= 0) {
    return NextResponse.json({ error: "La cantidad debe ser mayor a 0" }, { status: 400 });
  }
  if (typeof precio_total !== "number" || precio_total < 0) {
    return NextResponse.json({ error: "El precio total no puede ser negativo" }, { status: 400 });
  }
  if (!METODOS_PAGO.includes(metodo_pago)) {
    return NextResponse.json({ error: "Método de pago inválido" }, { status: 400 });
  }

  const supabase = getSupabase();
  const empresaId = usuario.empresa_id;

  // Verify insumo belongs to empresa
  const { data: insumoCheck } = await supabase
    .from("insumos")
    .select("id")
    .eq("id", insumo_id)
    .eq("empresa_id", empresaId)
    .single();

  if (!insumoCheck) {
    return NextResponse.json({ error: "Insumo no válido" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("compras")
    .insert({ insumo_id, cantidad, precio_total, fecha, proveedor, metodo_pago, empresa_id: empresaId })
    .select(`
      id, insumo_id, cantidad, precio_total, fecha, created_at,
      proveedor, metodo_pago,
      insumo:insumos(nombre, unidad)
    `)
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json(data, { status: 201 });
}
