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
  const empresaId = usuario.empresa_id;

  const [{ data: insumos, error: eInsumos }, { data: compras, error: eCompras }] =
    await Promise.all([
      supabase
        .from("insumos")
        .select("id, nombre, unidad")
        .eq("empresa_id", empresaId)
        .order("nombre"),
      supabase
        .from("compras")
        .select("insumo_id, precio_total, cantidad, fecha, created_at")
        .eq("empresa_id", empresaId)
        .order("fecha", { ascending: false })
        .order("created_at", { ascending: false }),
    ]);

  if (eInsumos) return NextResponse.json({ error: eInsumos.message }, { status: 500 });

  // Build latest-compra map: first compra per insumo_id is the most recent (already sorted)
  const latestCompra = new Map<string, { precio_total: number; cantidad: number }>();
  for (const c of compras ?? []) {
    if (!latestCompra.has(c.insumo_id)) {
      latestCompra.set(c.insumo_id, { precio_total: c.precio_total, cantidad: c.cantidad });
    }
  }

  const result = (insumos ?? []).map((i) => {
    const lc = latestCompra.get(i.id);
    return {
      id: i.id,
      nombre: i.nombre,
      unidad: i.unidad,
      precio_unitario: lc && lc.cantidad > 0 ? lc.precio_total / lc.cantidad : null,
    };
  });

  return NextResponse.json(result);
}

export async function POST(request: Request) {
  const authError = await requireRol(["dueno"]);
  if (authError) return authError;

  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = await request.json();
  const nombre = (body.nombre ?? "").trim();
  const { unidad } = body;

  if (!nombre) return NextResponse.json({ error: "El nombre es requerido" }, { status: 400 });
  if (!["g", "ml", "pza"].includes(unidad)) {
    return NextResponse.json({ error: "Unidad inválida (usa 'g', 'ml' o 'pza')" }, { status: 400 });
  }

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("insumos")
    .insert({ nombre, unidad, empresa_id: usuario.empresa_id })
    .select("id, nombre, unidad")
    .single();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json({ error: "Ya existe un insumo con ese nombre" }, { status: 409 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ...data, precio_unitario: null }, { status: 201 });
}
