import { NextResponse } from "next/server";
import { getEmpresaIdFromSession } from "@/lib/auth-server";
import { getSupabase } from "@/lib/supabase";
import { calcularCVU } from "@/lib/cvu";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Params = { params: { id: string } };

export async function GET(_request: Request, { params }: Params) {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const supabase = getSupabase();
  const { id: productoId } = params;

  // Verify product belongs to empresa
  const { data: producto } = await supabase
    .from("productos")
    .select("id")
    .eq("id", productoId)
    .eq("empresa_id", empresaId)
    .single();

  if (!producto) return NextResponse.json({ error: "Producto no encontrado" }, { status: 404 });

  // Get recipe items with insumo details
  const { data: items, error: eItems } = await supabase
    .from("producto_insumos")
    .select("insumo_id, cantidad_usada, insumo:insumos(nombre, unidad)")
    .eq("producto_id", productoId)
    .eq("empresa_id", empresaId);

  if (eItems) return NextResponse.json({ error: eItems.message }, { status: 500 });

  // Calculate CVU
  const cvu = await calcularCVU(productoId, empresaId);

  return NextResponse.json({ items: items ?? [], cvu });
}

export async function PUT(request: Request, { params }: Params) {
  const { empresaId, error } = await getEmpresaIdFromSession();
  if (error) return error;

  const supabase = getSupabase();
  const { id: productoId } = params;

  // Verify product belongs to empresa
  const { data: producto } = await supabase
    .from("productos")
    .select("id")
    .eq("id", productoId)
    .eq("empresa_id", empresaId)
    .single();

  if (!producto) return NextResponse.json({ error: "Producto no encontrado" }, { status: 404 });

  const body = await request.json();
  const items: { insumo_id: string; cantidad_usada: number }[] = body.items ?? [];

  // Validate items
  for (const item of items) {
    if (!item.insumo_id) {
      return NextResponse.json({ error: "insumo_id es requerido en cada item" }, { status: 400 });
    }
    if (typeof item.cantidad_usada !== "number" || item.cantidad_usada <= 0) {
      return NextResponse.json({ error: "cantidad_usada debe ser mayor a 0" }, { status: 400 });
    }
  }

  // Validate all insumos belong to empresa
  if (items.length > 0) {
    const insumoIds = Array.from(new Set(items.map((i) => i.insumo_id)));
    const { data: insumosCheck } = await supabase
      .from("insumos")
      .select("id")
      .in("id", insumoIds)
      .eq("empresa_id", empresaId);

    if (!insumosCheck || insumosCheck.length !== insumoIds.length) {
      return NextResponse.json({ error: "Uno o más insumos no son válidos" }, { status: 400 });
    }
  }

  // Replace recipe: delete all + insert new
  const { error: eDel } = await supabase
    .from("producto_insumos")
    .delete()
    .eq("producto_id", productoId)
    .eq("empresa_id", empresaId);

  if (eDel) return NextResponse.json({ error: eDel.message }, { status: 500 });

  if (items.length > 0) {
    const { error: eIns } = await supabase.from("producto_insumos").insert(
      items.map((item) => ({
        producto_id: productoId,
        insumo_id: item.insumo_id,
        cantidad_usada: item.cantidad_usada,
        empresa_id: empresaId,
      }))
    );
    if (eIns) return NextResponse.json({ error: eIns.message }, { status: 500 });
  }

  // Return updated CVU
  const cvu = await calcularCVU(productoId, empresaId);
  return NextResponse.json({ ok: true, cvu });
}
