"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { formatMXN } from "@/lib/format";

type Insumo = { id: string; nombre: string; unidad: "g" | "ml" | "pza" };
type Compra = {
  id: string;
  insumo_id: string;
  cantidad: number;
  precio_total: number;
  fecha: string;
  proveedor: string | null;
  metodo_pago: string;
  insumo: { nombre: string; unidad: "g" | "ml" | "pza" };
};

const METODO_LABELS: Record<string, string> = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  credito: "Crédito",
};

const MESES_CORTOS = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];

function formatFechaCorta(fechaStr: string): string {
  const [, month, day] = fechaStr.split("-").map(Number);
  return `${day} ${MESES_CORTOS[month - 1]}`;
}

function formatCantidad(cantidad: number, unidad: string): string {
  if (unidad === "g" && cantidad >= 1000) return `${cantidad / 1000} kg`;
  if (unidad === "ml" && cantidad >= 1000) return `${cantidad / 1000} L`;
  return `${cantidad} ${unidad}`;
}

function formatPrecioUnitario(precioTotal: number, cantidad: number, unidad: string): string {
  if (cantidad === 0) return "—";
  const u = precioTotal / cantidad;
  if (unidad === "g") return `${formatMXN(u * 1000)}/kg`;
  if (unidad === "ml") return `${formatMXN(u * 1000)}/L`;
  return `${formatMXN(u)}/pza`;
}

function defaultDisplayUnit(unidad?: string): string {
  if (unidad === "g") return "kg";
  if (unidad === "ml") return "L";
  return "pza";
}

function hoy(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const INPUT_CLS =
  "w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-sm text-text-strong focus:outline-none focus:ring-2 focus:ring-[#F97316] focus:ring-offset-2 focus:ring-offset-bg";

export default function ComprasPage() {
  const [compras, setCompras] = useState<Compra[]>([]);
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);

  // Modal state
  const [insumoId, setInsumoId] = useState("");
  const [displayUnit, setDisplayUnit] = useState("kg");
  const [cantidad, setCantidad] = useState("");
  const [precioTotal, setPrecioTotal] = useState("");
  const [fecha, setFecha] = useState(hoy());
  const [proveedor, setProveedor] = useState("");
  const [metodoPago, setMetodoPago] = useState("efectivo");
  const [proveedoresLista, setProveedoresLista] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorModal, setErrorModal] = useState("");

  const fetchAll = useCallback(async () => {
    setLoading(true);
    const [cRes, iRes] = await Promise.all([
      fetch("/api/compras", { cache: "no-store" }),
      fetch("/api/insumos", { cache: "no-store" }),
    ]);
    const [cData, iData] = await Promise.all([cRes.json(), iRes.json()]);
    setCompras(Array.isArray(cData) ? cData : []);
    setInsumos(Array.isArray(iData) ? iData : []);
    setLoading(false);
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  async function openModal() {
    const pRes = await fetch("/api/compras/proveedores", { cache: "no-store" });
    const pData = await pRes.json();
    setProveedoresLista(Array.isArray(pData) ? pData : []);

    const first = insumos[0];
    const firstId = first?.id ?? "";
    setInsumoId(firstId);
    setDisplayUnit(defaultDisplayUnit(first?.unidad));
    setCantidad("");
    setPrecioTotal("");
    setFecha(hoy());
    setProveedor("");
    setMetodoPago("efectivo");
    setErrorModal("");
    setShowModal(true);
  }

  function onInsumoChange(id: string) {
    setInsumoId(id);
    const ins = insumos.find((i) => i.id === id);
    setDisplayUnit(defaultDisplayUnit(ins?.unidad));
    setCantidad("");
  }

  async function handleSave() {
    if (!insumoId || !cantidad || !precioTotal || !fecha) {
      setErrorModal("Completa todos los campos requeridos");
      return;
    }
    const cantNum = parseFloat(cantidad);
    if (isNaN(cantNum) || cantNum <= 0) {
      setErrorModal("La cantidad debe ser mayor a 0");
      return;
    }
    const precioNum = parseFloat(precioTotal);
    if (isNaN(precioNum) || precioNum < 0) {
      setErrorModal("El precio no puede ser negativo");
      return;
    }

    let cantidadBase = cantNum;
    if (displayUnit === "kg") cantidadBase = cantNum * 1000;
    if (displayUnit === "L") cantidadBase = cantNum * 1000;

    setSaving(true);
    const res = await fetch("/api/compras", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        insumo_id: insumoId,
        cantidad: Math.round(cantidadBase),
        precio_total: Math.round(precioNum * 100),
        fecha,
        proveedor: proveedor.trim() || null,
        metodo_pago: metodoPago,
      }),
    });
    setSaving(false);

    if (!res.ok) {
      const d = await res.json();
      setErrorModal(d.error ?? "Error al guardar");
      return;
    }
    setShowModal(false);
    fetchAll();
  }

  async function handleDelete(id: string) {
    if (!confirm("¿Eliminar esta compra?")) return;
    await fetch(`/api/compras/${id}`, { method: "DELETE" });
    fetchAll();
  }

  const insumoSel = insumos.find((i) => i.id === insumoId);
  const opcionesUnidad =
    insumoSel?.unidad === "g" ? ["g", "kg"] :
    insumoSel?.unidad === "ml" ? ["ml", "L"] :
    ["pza"];

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-lg font-semibold text-text-strong">Compras recientes</h2>
        <button
          onClick={openModal}
          className="flex items-center gap-2 px-4 py-2 bg-[#F97316] hover:bg-[#EA6C0A] text-black font-semibold text-sm rounded-xl transition-colors duration-150 min-h-[40px]"
        >
          + Registrar compra
        </button>
      </div>

      {/* Content */}
      {loading ? (
        <p className="text-muted text-sm">Cargando...</p>
      ) : compras.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
          <p className="text-muted text-sm max-w-xs">
            Registra tu primera compra para empezar a calcular costos reales
          </p>
          <button
            onClick={openModal}
            className="px-4 py-2 bg-[#F97316] hover:bg-[#EA6C0A] text-black font-semibold text-sm rounded-xl transition-colors duration-150"
          >
            + Registrar compra
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-surface-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-2">
                <th className="text-left px-4 py-3 text-muted font-medium">Fecha</th>
                <th className="text-left px-4 py-3 text-muted font-medium">Insumo</th>
                <th className="text-left px-4 py-3 text-muted font-medium">Cantidad</th>
                <th className="text-left px-4 py-3 text-muted font-medium">Total</th>
                <th className="text-left px-4 py-3 text-muted font-medium">Precio unitario</th>
                <th className="text-left px-4 py-3 text-muted font-medium">Proveedor</th>
                <th className="text-left px-4 py-3 text-muted font-medium">Pago</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {compras.map((c) => (
                <tr
                  key={c.id}
                  className="border-b border-surface-2 last:border-0 hover:bg-surface-2 transition-colors duration-100"
                >
                  <td className="px-4 py-3 text-muted whitespace-nowrap">
                    {formatFechaCorta(c.fecha)}
                  </td>
                  <td className="px-4 py-3 text-text-strong font-medium whitespace-nowrap">
                    {c.insumo.nombre}
                  </td>
                  <td className="px-4 py-3 text-text whitespace-nowrap">
                    {formatCantidad(c.cantidad, c.insumo.unidad)}
                  </td>
                  <td className="px-4 py-3 text-text whitespace-nowrap">
                    {formatMXN(c.precio_total)}
                  </td>
                  <td className="px-4 py-3 text-text whitespace-nowrap">
                    {formatPrecioUnitario(c.precio_total, c.cantidad, c.insumo.unidad)}
                  </td>
                  <td className="px-4 py-3 text-text whitespace-nowrap">
                    {c.proveedor ? c.proveedor : <span className="text-muted">—</span>}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className="text-xs px-2 py-0.5 rounded-full bg-surface-2 text-muted">
                      {METODO_LABELS[c.metodo_pago] ?? c.metodo_pago}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => handleDelete(c.id)}
                      className="text-muted hover:text-error transition-colors duration-150"
                      title="Eliminar compra"
                    >
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-surface border border-surface-2 rounded-2xl w-full max-w-md p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-semibold text-text-strong">Registrar compra</h3>

            {insumos.length === 0 ? (
              <div className="text-center py-4 flex flex-col gap-3">
                <p className="text-muted text-sm">Primero crea un insumo para poder registrar una compra</p>
                <Link
                  href="/compras/insumos"
                  onClick={() => setShowModal(false)}
                  className="text-[#F97316] text-sm hover:underline"
                >
                  Ir a Insumos →
                </Link>
              </div>
            ) : (
              <>
                {/* Insumo */}
                <div>
                  <label className="block text-sm text-muted mb-1">Insumo</label>
                  <select
                    value={insumoId}
                    onChange={(e) => onInsumoChange(e.target.value)}
                    className={INPUT_CLS}
                  >
                    {insumos.map((i) => (
                      <option key={i.id} value={i.id}>{i.nombre}</option>
                    ))}
                  </select>
                </div>

                {/* Cantidad + unidad */}
                <div>
                  <label className="block text-sm text-muted mb-1">Cantidad</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      value={cantidad}
                      onChange={(e) => setCantidad(e.target.value)}
                      placeholder="0"
                      min="0"
                      step="any"
                      className={INPUT_CLS}
                    />
                    <select
                      value={displayUnit}
                      onChange={(e) => setDisplayUnit(e.target.value)}
                      className="bg-surface-2 border border-border rounded-xl px-3 py-2 text-sm text-text-strong focus:outline-none focus:ring-2 focus:ring-[#F97316] focus:ring-offset-2 focus:ring-offset-bg"
                    >
                      {opcionesUnidad.map((u) => (
                        <option key={u} value={u}>{u}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Precio total */}
                <div>
                  <label className="block text-sm text-muted mb-1">Precio total ($)</label>
                  <input
                    type="number"
                    value={precioTotal}
                    onChange={(e) => setPrecioTotal(e.target.value)}
                    placeholder="0.00"
                    min="0"
                    step="0.01"
                    className={INPUT_CLS}
                  />
                </div>

                {/* Fecha */}
                <div>
                  <label className="block text-sm text-muted mb-1">Fecha</label>
                  <input
                    type="date"
                    value={fecha}
                    onChange={(e) => setFecha(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>

                {/* Proveedor */}
                <div>
                  <label className="block text-sm text-muted mb-1">
                    Proveedor <span className="text-xs text-muted">(opcional)</span>
                  </label>
                  <input
                    list="proveedores-list"
                    type="text"
                    value={proveedor}
                    onChange={(e) => setProveedor(e.target.value)}
                    placeholder="Ej. Costco, proveedor local..."
                    className={INPUT_CLS}
                  />
                  <datalist id="proveedores-list">
                    {proveedoresLista.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>

                {/* Método de pago */}
                <div>
                  <label className="block text-sm text-muted mb-1">Método de pago</label>
                  <select
                    value={metodoPago}
                    onChange={(e) => setMetodoPago(e.target.value)}
                    className={INPUT_CLS}
                  >
                    <option value="efectivo">Efectivo</option>
                    <option value="transferencia">Transferencia</option>
                    <option value="tarjeta">Tarjeta</option>
                    <option value="credito">Crédito</option>
                  </select>
                </div>

                {errorModal && (
                  <p className="text-error text-sm">{errorModal}</p>
                )}

                <div className="flex gap-3 pt-1">
                  <button
                    onClick={() => setShowModal(false)}
                    className="flex-1 px-4 py-2 border border-surface-2 text-text-strong font-medium text-sm rounded-xl hover:bg-surface-2 transition-colors duration-150 min-h-[40px]"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={saving}
                    className="flex-1 px-4 py-2 bg-[#F97316] hover:bg-[#EA6C0A] disabled:opacity-50 text-black font-semibold text-sm rounded-xl transition-colors duration-150 min-h-[40px]"
                  >
                    {saving ? "Guardando..." : "Guardar"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
