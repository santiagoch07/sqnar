import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getEmpresaIdFromSession } from "@/lib/auth-server";
import type { Insumo } from "@/lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type ProveedorEmbed = { id: string; nombre: string } | null;
type InsumoProveedorEmbed = {
  id: string;
  es_principal: boolean;
  precio_actual_centavos: number;
  proveedor: ProveedorEmbed;
};
type InsumoRow = Insumo & { insumo_proveedores: InsumoProveedorEmbed[] };

export async function GET() {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const supabase = getSupabase();
  const { data, error: dbError } = await supabase
    .from("insumos")
    .select(
      "*, insumo_proveedores(id, es_principal, precio_actual_centavos, proveedor:proveedores(id, nombre))"
    )
    .eq("empresa_id", empresaId)
    .order("nombre", { ascending: true });

  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });

  const insumos = (data ?? []).map((row) => {
    const { insumo_proveedores, ...insumo } = row as unknown as InsumoRow;
    const proveedores = insumo_proveedores ?? [];
    const principal = proveedores.find((ip) => ip.es_principal) ?? null;

    return {
      ...insumo,
      proveedor_principal: principal
        ? {
            id: principal.proveedor?.id ?? null,
            nombre: principal.proveedor?.nombre ?? null,
            precio_actual_centavos: principal.precio_actual_centavos,
          }
        : null,
      total_proveedores: proveedores.length,
    };
  });

  return NextResponse.json(insumos);
}
