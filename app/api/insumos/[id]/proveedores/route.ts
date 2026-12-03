import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getEmpresaIdFromSession } from "@/lib/auth-server";
import { convertirCompraAUnidadBase } from "@/lib/inventario";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Params = { params: { id: string } };

type ProveedorEmbed = {
  id: string;
  nombre: string;
  contacto: string | null;
  notas: string | null;
} | null;

type InsumoProveedorRow = {
  id: string;
  proveedor_id: string;
  es_principal: boolean;
  precio_actual_centavos: number;
  proveedor: ProveedorEmbed;
};

export async function GET(_request: Request, { params }: Params) {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const supabase = getSupabase();
  const { id } = params;

  const { data: insumo, error: insumoError } = await supabase
    .from("insumos")
    .select("id")
    .eq("id", id)
    .eq("empresa_id", empresaId)
    .maybeSingle();

  if (insumoError) return NextResponse.json({ error: insumoError.message }, { status: 500 });
  if (!insumo) return NextResponse.json({ error: "Insumo no encontrado" }, { status: 404 });

  const [{ data: insumoProveedores, error: ipError }, { data: historial, error: histError }] =
    await Promise.all([
      supabase
        .from("insumo_proveedores")
        .select(
          "id, proveedor_id, es_principal, precio_actual_centavos, proveedor:proveedores(id, nombre, contacto, notas)"
        )
        .eq("insumo_id", id),
      supabase
        .from("historial_precios")
        .select("id, proveedor_id, precio, fecha")
        .eq("insumo_id", id)
        .order("fecha", { ascending: false }),
    ]);

  if (ipError) return NextResponse.json({ error: ipError.message }, { status: 500 });
  if (histError) return NextResponse.json({ error: histError.message }, { status: 500 });

  const rows = (insumoProveedores ?? []) as unknown as InsumoProveedorRow[];
  const historialRows = historial ?? [];

  const proveedores = rows.map((ip) => ({
    id: ip.id,
    proveedor_id: ip.proveedor_id,
    nombre: ip.proveedor?.nombre ?? null,
    contacto: ip.proveedor?.contacto ?? null,
    notas: ip.proveedor?.notas ?? null,
    es_principal: ip.es_principal,
    precio_actual_centavos: ip.precio_actual_centavos,
    historial: historialRows.filter((h) => h.proveedor_id === ip.proveedor_id),
  }));

  return NextResponse.json(proveedores);
}

// ─── POST /api/insumos/[id]/proveedores ───────────────────────────────────────
// Agrega un proveedor al insumo, o actualiza su precio si ya estaba
// vinculado. El precio se captura como se compra ("$270 por 3 de 900 g")
// y aquí se convierte a centavos por unidad base.
export async function POST(request: Request, { params }: Params) {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Body inválido" }, { status: 400 });

  const {
    proveedor_id = null,
    nombre_proveedor,
    contacto = null,
    notas = null,
    es_principal = false,
    factor_conversion,
    cantidad_comprada = 1,
    costo_total_pesos,
  } = body as {
    proveedor_id?: string | null;
    nombre_proveedor?: string;
    contacto?: string | null;
    notas?: string | null;
    es_principal?: boolean;
    factor_conversion?: number;
    cantidad_comprada?: number;
    costo_total_pesos?: number;
  };

  if (!proveedor_id && !nombre_proveedor?.trim()) {
    return NextResponse.json({ error: "El nombre del proveedor es requerido" }, { status: 400 });
  }
  if (typeof factor_conversion !== "number" || !(factor_conversion > 0)) {
    return NextResponse.json({ error: "El contenido de la presentación debe ser mayor a 0" }, { status: 400 });
  }
  if (typeof cantidad_comprada !== "number" || !(cantidad_comprada > 0)) {
    return NextResponse.json({ error: "La cantidad debe ser mayor a 0" }, { status: 400 });
  }
  if (typeof costo_total_pesos !== "number" || !(costo_total_pesos > 0)) {
    return NextResponse.json({ error: "El precio debe ser mayor a 0" }, { status: 400 });
  }

  const { precioUnitarioCentavos } = convertirCompraAUnidadBase(
    cantidad_comprada,
    factor_conversion,
    Math.round(costo_total_pesos * 100)
  );

  const supabase = getSupabase();
  const { data, error: rpcError } = await supabase.rpc("vincular_proveedor_insumo", {
    p_empresa_id: empresaId,
    p_insumo_id: params.id,
    p_proveedor_id: proveedor_id,
    p_nombre_proveedor: nombre_proveedor?.trim() ?? null,
    p_contacto: contacto,
    p_notas: notas,
    p_es_principal: es_principal,
    p_precio_unitario_centavos: precioUnitarioCentavos,
  });

  if (rpcError) {
    const status = rpcError.message.includes("no encontrado") ? 404 : 500;
    return NextResponse.json({ error: rpcError.message }, { status });
  }

  return NextResponse.json(data, { status: 201 });
}
