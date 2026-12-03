import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getEmpresaIdFromSession } from "@/lib/auth-server";
import { convertirCompraAUnidadBase, esUnidadBase, UNIDADES_BASE } from "@/lib/inventario";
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
type EmpaqueEmbed = { id: string; nombre: string; factor_conversion: number };
type InsumoRow = Insumo & {
  insumo_proveedores: InsumoProveedorEmbed[];
  empaques_insumo: EmpaqueEmbed[];
};

export async function GET() {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const supabase = getSupabase();
  const { data, error: dbError } = await supabase
    .from("insumos")
    .select(
      "*, insumo_proveedores(id, es_principal, precio_actual_centavos, proveedor:proveedores(id, nombre)), empaques_insumo(id, nombre, factor_conversion)"
    )
    .eq("empresa_id", empresaId)
    .order("nombre", { ascending: true });

  if (dbError) return NextResponse.json({ error: dbError.message }, { status: 500 });

  const insumos = (data ?? []).map((row) => {
    const { insumo_proveedores, empaques_insumo, ...insumo } = row as unknown as InsumoRow;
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
      empaques: empaques_insumo ?? [],
    };
  });

  return NextResponse.json(insumos);
}

// ─── POST /api/insumos ────────────────────────────────────────────────────────
// Crea un insumo completo en una transacción via RPC de Postgres:
//   insumo + empaques_insumo + insumo_proveedores + historial_precios inicial.
// El precio/unidad-base se calcula aquí con convertirCompraAUnidadBase antes
// de enviarlo al RPC (que solo inserta — no recalcula).

type EmpaqueInput = {
  nombre: string;
  factor_conversion: number;
};

type ProveedorEntradaInput = {
  proveedor_id?: string | null;
  nombre_proveedor?: string;
  contacto?: string | null;
  notas?: string | null;
  es_principal: boolean;
  factor_conversion: number;
  cantidad_comprada: number;
  costo_total_pesos: number;
};

export async function POST(request: Request) {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Body inválido" }, { status: 400 });

  const {
    nombre,
    unidad_medida,
    punto_reorden = 0,
    empaques = [],
    proveedor_entradas = [],
  } = body as {
    nombre?: string;
    unidad_medida?: string;
    punto_reorden?: number;
    empaques?: EmpaqueInput[];
    proveedor_entradas?: ProveedorEntradaInput[];
  };

  // ── Validaciones ──────────────────────────────────────────
  if (!nombre?.trim()) {
    return NextResponse.json({ error: "El nombre es requerido" }, { status: 400 });
  }
  if (!esUnidadBase(unidad_medida)) {
    return NextResponse.json(
      { error: `La unidad de medida debe ser una de: ${UNIDADES_BASE.join(", ")}` },
      { status: 400 }
    );
  }
  if (typeof punto_reorden !== "number" || Number.isNaN(punto_reorden) || punto_reorden < 0) {
    return NextResponse.json({ error: "El punto de reorden no puede ser negativo" }, { status: 400 });
  }

  for (const emp of empaques) {
    if (!emp.nombre?.trim()) {
      return NextResponse.json({ error: "Cada empaque debe tener nombre" }, { status: 400 });
    }
    if (typeof emp.factor_conversion !== "number" || emp.factor_conversion <= 0) {
      return NextResponse.json(
        { error: `factor_conversion inválido en empaque "${emp.nombre}"` },
        { status: 400 }
      );
    }
  }

  if (proveedor_entradas.length > 0) {
    const principalesCount = proveedor_entradas.filter((e) => e.es_principal).length;
    if (principalesCount !== 1) {
      return NextResponse.json(
        { error: "Debe marcarse exactamente un proveedor como principal" },
        { status: 400 }
      );
    }
    for (const pe of proveedor_entradas) {
      if (!pe.proveedor_id && !pe.nombre_proveedor?.trim()) {
        return NextResponse.json({ error: "El nombre del proveedor es requerido" }, { status: 400 });
      }
      if (typeof pe.factor_conversion !== "number" || pe.factor_conversion <= 0) {
        return NextResponse.json({ error: "factor_conversion del proveedor debe ser > 0" }, { status: 400 });
      }
      if (typeof pe.cantidad_comprada !== "number" || pe.cantidad_comprada <= 0) {
        return NextResponse.json({ error: "cantidad_comprada debe ser > 0" }, { status: 400 });
      }
      if (typeof pe.costo_total_pesos !== "number" || pe.costo_total_pesos <= 0) {
        return NextResponse.json({ error: "costo_total_pesos debe ser > 0" }, { status: 400 });
      }
    }
  }

  // ── Convertir precios usando convertirCompraAUnidadBase ───
  const rpcEntradas = proveedor_entradas.map((pe) => {
    const costoTotalCentavos = Math.round(pe.costo_total_pesos * 100);
    const { precioUnitarioCentavos } = convertirCompraAUnidadBase(
      pe.cantidad_comprada,
      pe.factor_conversion,
      costoTotalCentavos
    );
    return {
      proveedor_id: pe.proveedor_id ?? null,
      nombre_proveedor: pe.nombre_proveedor ?? null,
      contacto: pe.contacto ?? null,
      notas: pe.notas ?? null,
      es_principal: pe.es_principal,
      precio_unitario_centavos: precioUnitarioCentavos,
    };
  });

  // ── Llamar RPC (una sola transacción en Postgres) ─────────
  const supabase = getSupabase();
  const { data, error: rpcError } = await supabase.rpc("crear_insumo_completo", {
    p_empresa_id: empresaId,
    p_nombre: nombre.trim(),
    p_unidad_medida: unidad_medida,
    p_punto_reorden: punto_reorden,
    p_empaques: empaques,
    p_proveedor_entradas: rpcEntradas,
  });

  if (rpcError) {
    return NextResponse.json({ error: rpcError.message }, { status: 500 });
  }

  return NextResponse.json(data, { status: 201 });
}
