import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUsuarioActual } from "@/lib/auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

// ─── GET /api/compras ─────────────────────────────────────────────────────────
// Últimas 200 compras de la empresa, de la más reciente a la más antigua.
export async function GET() {
  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("compras_insumos")
    .select(
      "id, insumo_id, proveedor_id, empaque_nombre, cantidad_empaques, factor_conversion, cantidad_base, costo_total_centavos, precio_unitario_centavos, fecha, notas, created_at, insumo:insumos(nombre, unidad_medida), proveedor:proveedores(nombre)"
    )
    .eq("empresa_id", usuario.empresa_id)
    .order("fecha", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json(data ?? []);
}

// ─── POST /api/compras ────────────────────────────────────────────────────────
// Registra una compra vía RPC registrar_compra: en una transacción entra
// el stock, se guarda el movimiento, y se actualiza precio vigente e
// historial del proveedor. El precio por unidad base lo calcula Postgres.
export async function POST(request: Request) {
  const usuario = await getUsuarioActual();
  if (!usuario) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Body inválido" }, { status: 400 });

  const {
    insumo_id,
    proveedor_id = null,
    nombre_proveedor,
    empaque_nombre = null,
    cantidad_empaques,
    factor_conversion,
    costo_total_pesos,
    fecha,
    notas = null,
    hacer_principal = false,
  } = body as {
    insumo_id?: string;
    proveedor_id?: string | null;
    nombre_proveedor?: string;
    empaque_nombre?: string | null;
    cantidad_empaques?: number;
    factor_conversion?: number;
    costo_total_pesos?: number;
    fecha?: string;
    notas?: string | null;
    hacer_principal?: boolean;
  };

  if (!insumo_id) return NextResponse.json({ error: "El insumo es requerido" }, { status: 400 });
  if (!proveedor_id && !nombre_proveedor?.trim()) {
    return NextResponse.json({ error: "El proveedor es requerido" }, { status: 400 });
  }
  if (typeof cantidad_empaques !== "number" || !(cantidad_empaques > 0)) {
    return NextResponse.json({ error: "La cantidad debe ser mayor a 0" }, { status: 400 });
  }
  if (typeof factor_conversion !== "number" || !(factor_conversion > 0)) {
    return NextResponse.json({ error: "El contenido de la presentación debe ser mayor a 0" }, { status: 400 });
  }
  if (typeof costo_total_pesos !== "number" || !(costo_total_pesos > 0)) {
    return NextResponse.json({ error: "El costo total debe ser mayor a 0" }, { status: 400 });
  }
  if (fecha !== undefined && !FECHA_RE.test(fecha)) {
    return NextResponse.json({ error: "Fecha inválida" }, { status: 400 });
  }

  const supabase = getSupabase();
  const { data, error: rpcError } = await supabase.rpc("registrar_compra", {
    p_empresa_id: usuario.empresa_id,
    p_insumo_id: insumo_id,
    p_proveedor_id: proveedor_id,
    p_nombre_proveedor: nombre_proveedor?.trim() ?? null,
    p_empaque_nombre: empaque_nombre,
    p_cantidad_empaques: cantidad_empaques,
    p_factor_conversion: factor_conversion,
    p_costo_total_centavos: Math.round(costo_total_pesos * 100),
    p_fecha: fecha ?? null,
    p_notas: notas,
    p_usuario_id: usuario.id,
    p_hacer_principal: hacer_principal,
  });

  if (rpcError) {
    const status = rpcError.message.includes("no encontrado") ? 404 : 500;
    return NextResponse.json({ error: rpcError.message }, { status });
  }

  return NextResponse.json(data, { status: 201 });
}
