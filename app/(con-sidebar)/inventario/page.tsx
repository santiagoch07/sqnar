"use client";

import { useEffect, useState, useCallback } from "react";
import { Boxes, Truck, ArrowUp, ArrowDown, Minus } from "lucide-react";
import { formatMXN, formatFechaEspanol } from "@/lib/format";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import Modal from "@/components/ui/Modal";
import Input from "@/components/ui/Input";
import Spinner from "@/components/ui/Spinner";

type ProveedorPrincipal = {
  id: string | null;
  nombre: string | null;
  precio_actual_centavos: number;
} | null;

type Insumo = {
  id: string;
  nombre: string;
  unidad_medida: string;
  cantidad_actual: number;
  punto_reorden: number;
  proveedor_principal: ProveedorPrincipal;
  total_proveedores: number;
};

type HistorialPrecio = { id: string; proveedor_id: string; precio: number; fecha: string };

type ProveedorDetalle = {
  id: string;
  proveedor_id: string;
  nombre: string | null;
  contacto: string | null;
  notas: string | null;
  es_principal: boolean;
  precio_actual_centavos: number;
  historial: HistorialPrecio[];
};

type EstadoStock = "ok" | "bajo" | "agotado";

function estadoStock(insumo: Insumo): EstadoStock {
  if (insumo.cantidad_actual <= 0) return "agotado";
  if (insumo.cantidad_actual <= insumo.punto_reorden) return "bajo";
  return "ok";
}

const ESTADO_STOCK_CONFIG: Record<EstadoStock, { label: string; badge: "success" | "warning" | "error"; bar: string }> = {
  ok:      { label: "OK",      badge: "success", bar: "bg-success" },
  bajo:    { label: "Bajo",    badge: "warning", bar: "bg-orange-400" },
  agotado: { label: "Agotado", badge: "error",   bar: "bg-error" },
};

function fillPct(insumo: Insumo): number {
  if (insumo.punto_reorden <= 0) return insumo.cantidad_actual > 0 ? 100 : 0;
  const pct = (insumo.cantidad_actual / (insumo.punto_reorden * 2)) * 100;
  return Math.max(0, Math.min(100, pct));
}

function formatCantidad(cantidad: number): string {
  return Number.isInteger(cantidad) ? String(cantidad) : cantidad.toFixed(2);
}

export default function InsumosPage() {
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [loading, setLoading] = useState(true);

  const [detalleAbierto, setDetalleAbierto] = useState<Insumo | null>(null);
  const [proveedores, setProveedores] = useState<ProveedorDetalle[]>([]);
  const [cargandoProveedores, setCargandoProveedores] = useState(false);

  const [ajusteAbierto, setAjusteAbierto] = useState<Insumo | null>(null);
  const [delta, setDelta] = useState("");
  const [motivo, setMotivo] = useState("");
  const [guardandoAjuste, setGuardandoAjuste] = useState(false);
  const [errorAjuste, setErrorAjuste] = useState("");

  const fetchInsumos = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/insumos", { cache: "no-store" });
    setInsumos(await res.json());
    setLoading(false);
  }, []);

  useEffect(() => { fetchInsumos(); }, [fetchInsumos]);

  async function abrirDetalle(insumo: Insumo) {
    setDetalleAbierto(insumo);
    setCargandoProveedores(true);
    const res = await fetch(`/api/insumos/${insumo.id}/proveedores`, { cache: "no-store" });
    setProveedores(await res.json());
    setCargandoProveedores(false);
  }

  function abrirAjuste(insumo: Insumo) {
    setAjusteAbierto(insumo);
    setDelta("");
    setMotivo("");
    setErrorAjuste("");
  }

  async function guardarAjuste(e: React.FormEvent) {
    e.preventDefault();
    if (!ajusteAbierto) return;

    const cantidadDelta = parseFloat(delta);
    if (Number.isNaN(cantidadDelta) || cantidadDelta === 0) {
      setErrorAjuste("Ingresa una cantidad distinta de 0");
      return;
    }
    if (!motivo.trim()) {
      setErrorAjuste("El motivo es requerido");
      return;
    }

    setGuardandoAjuste(true);
    setErrorAjuste("");
    try {
      const res = await fetch(`/api/insumos/${ajusteAbierto.id}/ajuste`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cantidadDelta, motivo: motivo.trim() }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Error al guardar el ajuste");
      setAjusteAbierto(null);
      await fetchInsumos();
    } catch (err) {
      setErrorAjuste(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setGuardandoAjuste(false);
    }
  }

  return (
    <div className="space-y-6">
      {!loading && (
        <p className="text-sm text-muted">{insumos.length} insumos registrados</p>
      )}

      {loading && (
        <div className="flex justify-center py-20"><Spinner size={28} /></div>
      )}

      {!loading && insumos.length === 0 && (
        <div className="flex flex-col items-center gap-4 py-20">
          <Boxes size={48} className="text-muted" />
          <p className="text-lg text-muted">Aún no tienes insumos registrados</p>
        </div>
      )}

      {!loading && insumos.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {insumos.map((insumo) => {
            const estado = estadoStock(insumo);
            const cfg = ESTADO_STOCK_CONFIG[estado];

            return (
              <div key={insumo.id} className="bg-surface border border-border rounded-xl p-5 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-lg font-medium text-text-strong truncate">{insumo.nombre}</p>
                    <p className="text-xs text-muted mt-0.5">{insumo.unidad_medida}</p>
                  </div>
                  <Badge variant={cfg.badge}>{cfg.label}</Badge>
                </div>

                <div className="space-y-1.5">
                  <div className="h-1.5 bg-surface-2 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${cfg.bar}`}
                      style={{ width: `${fillPct(insumo)}%` }}
                    />
                  </div>
                  <p className="text-xs text-muted">
                    {formatCantidad(insumo.cantidad_actual)} {insumo.unidad_medida} · mínimo {formatCantidad(insumo.punto_reorden)}
                  </p>
                </div>

                <button
                  onClick={() => abrirDetalle(insumo)}
                  className="flex items-center justify-between gap-2 text-left rounded-lg -mx-1 px-1 py-1 hover:bg-surface-2 transition-colors duration-150"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Truck size={16} className="text-muted shrink-0" />
                    <span className="text-sm text-text truncate">
                      {insumo.proveedor_principal?.nombre ?? "Sin proveedor asignado"}
                    </span>
                  </span>
                  <span className="text-sm font-medium text-text-strong shrink-0">
                    {insumo.proveedor_principal
                      ? formatMXN(insumo.proveedor_principal.precio_actual_centavos)
                      : insumo.total_proveedores > 0
                      ? `${insumo.total_proveedores} proveedores`
                      : "—"}
                  </span>
                </button>

                <Button variant="secondary" size="sm" onClick={() => abrirAjuste(insumo)}>
                  Ajustar stock
                </Button>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal detalle de proveedores */}
      <Modal
        open={!!detalleAbierto}
        onClose={() => setDetalleAbierto(null)}
        title={detalleAbierto ? `Proveedores — ${detalleAbierto.nombre}` : undefined}
        maxWidth="lg"
      >
        <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto">
          {cargandoProveedores ? (
            <div className="flex justify-center py-10"><Spinner size={24} /></div>
          ) : proveedores.length === 0 ? (
            <p className="text-sm text-muted text-center py-10">Este insumo no tiene proveedores asignados.</p>
          ) : (
            proveedores.map((p) => (
              <div key={p.id} className="border border-border rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <p className="text-base font-medium text-text-strong truncate">
                      {p.nombre ?? "Proveedor sin nombre"}
                    </p>
                    {p.es_principal && <Badge variant="accent">Principal</Badge>}
                  </div>
                  <p className="text-base font-semibold text-text-strong shrink-0">
                    {formatMXN(p.precio_actual_centavos)}
                  </p>
                </div>

                {(p.contacto || p.notas) && (
                  <div className="text-xs text-muted space-y-0.5">
                    {p.contacto && <p>Contacto: {p.contacto}</p>}
                    {p.notas && <p>{p.notas}</p>}
                  </div>
                )}

                {p.historial.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-border">
                    <p className="text-xs text-muted uppercase tracking-wider">Historial de precios</p>
                    {p.historial.map((h, i) => {
                      const anterior = p.historial[i + 1];
                      const cambio = anterior ? h.precio - anterior.precio : 0;
                      return (
                        <div key={h.id} className="flex items-center justify-between text-sm">
                          <span className="text-muted">{formatFechaEspanol(h.fecha.slice(0, 10))}</span>
                          <span className="flex items-center gap-1.5 text-text">
                            {formatMXN(h.precio)}
                            {anterior && cambio > 0 && <ArrowUp size={12} className="text-error" />}
                            {anterior && cambio < 0 && <ArrowDown size={12} className="text-success" />}
                            {anterior && cambio === 0 && <Minus size={12} className="text-muted" />}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </Modal>

      {/* Modal ajuste manual */}
      <Modal
        open={!!ajusteAbierto}
        onClose={() => !guardandoAjuste && setAjusteAbierto(null)}
        title={ajusteAbierto ? `Ajustar stock — ${ajusteAbierto.nombre}` : undefined}
      >
        <form onSubmit={guardarAjuste} className="p-6 space-y-4">
          {errorAjuste && <p className="text-sm text-error bg-error/10 rounded-lg px-4 py-2">{errorAjuste}</p>}

          {ajusteAbierto && (
            <p className="text-sm text-muted">
              Cantidad actual:{" "}
              <span className="text-text font-medium">
                {formatCantidad(ajusteAbierto.cantidad_actual)} {ajusteAbierto.unidad_medida}
              </span>
            </p>
          )}

          <Input
            label={`Cantidad a sumar o restar (${ajusteAbierto?.unidad_medida ?? ""})`}
            type="number"
            step="any"
            value={delta}
            onChange={(e) => setDelta(e.target.value)}
            placeholder="Ej. -5 o 10"
            required
          />

          <Input
            label="Motivo *"
            type="text"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ej. Merma por caducidad"
            required
          />

          <div className="flex gap-3 pt-2">
            <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={() => setAjusteAbierto(null)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="lg" className="flex-1" disabled={guardandoAjuste}>
              {guardandoAjuste ? <Spinner size={16} /> : "Guardar ajuste"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
