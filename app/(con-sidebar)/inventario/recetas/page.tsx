"use client";

import { useEffect, useState, useCallback } from "react";
import { AlertTriangle, ClipboardList } from "lucide-react";
import { formatMXN } from "@/lib/format";
import Badge from "@/components/ui/Badge";
import Spinner from "@/components/ui/Spinner";

type RecetaLinea = {
  insumo_id: string;
  nombre: string | null;
  unidad_medida: string | null;
  cantidad_requerida: number;
  cantidad_actual: number | null;
};

type EstadoProducto = "disponible" | "warning" | "desactivado";

type ProductoReceta = {
  producto_id: string;
  nombre: string;
  disponible: boolean;
  receta: RecetaLinea[];
  costoCentavos: number;
  insumosSinPrecio: string[];
  estado: EstadoProducto;
};

const ESTADO_PRODUCTO_CONFIG: Record<EstadoProducto, { label: string; badge: "success" | "warning" | "default" }> = {
  disponible:  { label: "Disponible",  badge: "success" },
  warning:     { label: "Stock bajo",  badge: "warning" },
  desactivado: { label: "Desactivado", badge: "default" },
};

function unidadesPosibles(linea: RecetaLinea): number {
  if (linea.cantidad_actual === null || linea.cantidad_actual <= 0) return 0;
  if (linea.cantidad_requerida <= 0) return Infinity;
  return linea.cantidad_actual / linea.cantidad_requerida;
}

function formatCantidad(cantidad: number): string {
  return Number.isInteger(cantidad) ? String(cantidad) : cantidad.toFixed(2);
}

export default function RecetasPage() {
  const [productos, setProductos] = useState<ProductoReceta[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchRecetas = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/inventario/recetas", { cache: "no-store" });
    setProductos(await res.json());
    setLoading(false);
  }, []);

  useEffect(() => { fetchRecetas(); }, [fetchRecetas]);

  return (
    <div className="space-y-6">
      {!loading && (
        <p className="text-sm text-muted">{productos.length} productos con receta registrada</p>
      )}

      {loading && (
        <div className="flex justify-center py-20"><Spinner size={28} /></div>
      )}

      {!loading && productos.length === 0 && (
        <div className="flex flex-col items-center gap-4 py-20">
          <ClipboardList size={48} className="text-muted" />
          <p className="text-lg text-muted">Aún no hay productos con receta registrada</p>
        </div>
      )}

      {!loading && productos.length > 0 && (
        <div className="border border-border rounded-xl overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border">
                <th className="px-4 py-3 text-left text-xs text-muted uppercase tracking-widest font-medium">Producto</th>
                <th className="px-4 py-3 text-left text-xs text-muted uppercase tracking-widest font-medium">Insumos requeridos</th>
                <th className="px-4 py-3 text-right text-xs text-muted uppercase tracking-widest font-medium">Costo</th>
                <th className="px-4 py-3 text-center text-xs text-muted uppercase tracking-widest font-medium">Estado</th>
              </tr>
            </thead>
            <tbody>
              {productos.map((p) => {
                const posibles = p.receta.map((linea) => ({ linea, valor: unidadesPosibles(linea) }));
                const minValor = posibles.length > 0 ? Math.min(...posibles.map((x) => x.valor)) : 0;
                const cfg = ESTADO_PRODUCTO_CONFIG[p.estado];

                return (
                  <tr key={p.producto_id} className="border-b border-border last:border-0 hover:bg-surface-2 transition-colors align-top">
                    <td className="px-4 py-3 text-base font-medium text-text">{p.nombre}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {posibles.map(({ linea, valor }) => {
                          const esLimitante = valor === minValor;
                          return (
                            <span
                              key={linea.insumo_id}
                              className={`inline-flex items-center text-xs px-2 py-1 rounded-md border ${
                                esLimitante
                                  ? "border-error/40 bg-error/10 text-error"
                                  : "border-border bg-surface-2 text-text"
                              }`}
                              title={esLimitante ? "Insumo limitante" : undefined}
                            >
                              {linea.nombre ?? "—"} · {formatCantidad(linea.cantidad_requerida)}{linea.unidad_medida ?? ""}
                            </span>
                          );
                        })}
                      </div>
                      {p.insumosSinPrecio.length > 0 && (
                        <p className="flex items-center gap-1.5 text-xs text-orange-400 mt-2">
                          <AlertTriangle size={12} className="shrink-0" />
                          Sin proveedor principal: {p.insumosSinPrecio.join(", ")}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-base font-semibold text-text-strong">
                      {formatMXN(p.costoCentavos)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Badge variant={cfg.badge}>{cfg.label}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
