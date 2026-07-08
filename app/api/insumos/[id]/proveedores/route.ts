import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getEmpresaIdFromSession } from "@/lib/auth-server";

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
