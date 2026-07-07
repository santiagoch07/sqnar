"use client";

import { useEffect, useState, useCallback } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { formatMXN } from "@/lib/format";

type Insumo = {
  id: string;
  nombre: string;
  unidad: "g" | "ml" | "pza";
  precio_unitario: number | null;
};

const UNIDAD_LABELS: Record<string, string> = {
  g: "gramos",
  ml: "mililitros",
  pza: "piezas",
};

function formatPrecioUnitario(precioUnitario: number | null, unidad: string): string {
  if (precioUnitario === null) return "Sin compras";
  if (unidad === "g") return `${formatMXN(precioUnitario * 1000)}/kg`;
  if (unidad === "ml") return `${formatMXN(precioUnitario * 1000)}/L`;
  return `${formatMXN(precioUnitario)}/pza`;
}

const INPUT_CLS =
  "w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-sm text-text-strong focus:outline-none focus:ring-2 focus:ring-[#F97316] focus:ring-offset-2 focus:ring-offset-bg";

export default function InsumosPage() {
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [loading, setLoading] = useState(true);

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [createNombre, setCreateNombre] = useState("");
  const [createUnidad, setCreateUnidad] = useState<"g" | "ml" | "pza">("g");
  const [createError, setCreateError] = useState("");
  const [createSaving, setCreateSaving] = useState(false);

  // Edit modal
  const [showEdit, setShowEdit] = useState(false);
  const [editId, setEditId] = useState("");
  const [editNombre, setEditNombre] = useState("");
  const [editUnidad, setEditUnidad] = useState("");
  const [editError, setEditError] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  // Delete error alert
  const [deleteAlert, setDeleteAlert] = useState("");

  const fetchInsumos = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/insumos", { cache: "no-store" });
    const data = await res.json();
    setInsumos(Array.isArray(data) ? data : []);
    setLoading(false);
  }, []);

  useEffect(() => { fetchInsumos(); }, [fetchInsumos]);

  function openCreate() {
    setCreateNombre("");
    setCreateUnidad("g");
    setCreateError("");
    setShowCreate(true);
  }

  function openEdit(insumo: Insumo) {
    setEditId(insumo.id);
    setEditNombre(insumo.nombre);
    setEditUnidad(insumo.unidad);
    setEditError("");
    setShowEdit(true);
  }

  async function handleCreate() {
    const nombre = createNombre.trim();
    if (!nombre) { setCreateError("El nombre es requerido"); return; }
    setCreateSaving(true);
    const res = await fetch("/api/insumos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre, unidad: createUnidad }),
    });
    setCreateSaving(false);
    if (!res.ok) {
      const d = await res.json();
      setCreateError(d.error ?? "Error al crear");
      return;
    }
    setShowCreate(false);
    fetchInsumos();
  }

  async function handleEdit() {
    const nombre = editNombre.trim();
    if (!nombre) { setEditError("El nombre es requerido"); return; }
    setEditSaving(true);
    const res = await fetch(`/api/insumos/${editId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre }),
    });
    setEditSaving(false);
    if (!res.ok) {
      const d = await res.json();
      setEditError(d.error ?? "Error al guardar");
      return;
    }
    setShowEdit(false);
    fetchInsumos();
  }

  async function handleDelete(id: string, nombre: string) {
    if (!confirm(`¿Eliminar "${nombre}"?`)) return;
    setDeleteAlert("");
    const res = await fetch(`/api/insumos/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const d = await res.json();
      setDeleteAlert(d.error ?? "Error al eliminar");
      return;
    }
    fetchInsumos();
  }

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-lg font-semibold text-text-strong">Insumos</h2>
        <button
          onClick={openCreate}
          className="flex items-center gap-2 px-4 py-2 bg-[#F97316] hover:bg-[#EA6C0A] text-black font-semibold text-sm rounded-xl transition-colors duration-150 min-h-[40px]"
        >
          + Nuevo insumo
        </button>
      </div>

      {/* Delete alert */}
      {deleteAlert && (
        <div className="mb-4 px-4 py-3 rounded-xl border border-error bg-error/10 text-error text-sm">
          {deleteAlert}
          <button
            onClick={() => setDeleteAlert("")}
            className="ml-2 underline text-xs"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Content */}
      {loading ? (
        <p className="text-muted text-sm">Cargando...</p>
      ) : insumos.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
          <p className="text-muted text-sm max-w-xs">
            Crea tus insumos: café, leche, azúcar, vasos...
          </p>
          <button
            onClick={openCreate}
            className="px-4 py-2 bg-[#F97316] hover:bg-[#EA6C0A] text-black font-semibold text-sm rounded-xl transition-colors duration-150"
          >
            + Nuevo insumo
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-surface-2 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-2">
                <th className="text-left px-4 py-3 text-muted font-medium">Nombre</th>
                <th className="text-left px-4 py-3 text-muted font-medium">Unidad</th>
                <th className="text-left px-4 py-3 text-muted font-medium">Último precio</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {insumos.map((insumo) => (
                <tr
                  key={insumo.id}
                  className="border-b border-surface-2 last:border-0 hover:bg-surface-2 transition-colors duration-100"
                >
                  <td className="px-4 py-3 text-text-strong font-medium">{insumo.nombre}</td>
                  <td className="px-4 py-3">
                    <span className="text-xs px-2 py-0.5 rounded-full bg-surface-2 text-muted">
                      {UNIDAD_LABELS[insumo.unidad] ?? insumo.unidad}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {insumo.precio_unitario !== null ? (
                      <span className="text-text">{formatPrecioUnitario(insumo.precio_unitario, insumo.unidad)}</span>
                    ) : (
                      <span className="text-muted text-xs">Sin compras</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2 justify-end">
                      <button
                        onClick={() => openEdit(insumo)}
                        className="text-muted hover:text-text-strong transition-colors duration-150"
                        title="Editar"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        onClick={() => handleDelete(insumo.id, insumo.nombre)}
                        className="text-muted hover:text-error transition-colors duration-150"
                        title="Eliminar"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-surface border border-surface-2 rounded-2xl w-full max-w-sm p-6 flex flex-col gap-4">
            <h3 className="text-lg font-semibold text-text-strong">Nuevo insumo</h3>

            <div>
              <label className="block text-sm text-muted mb-1">Nombre</label>
              <input
                type="text"
                value={createNombre}
                onChange={(e) => setCreateNombre(e.target.value)}
                placeholder="Ej. Café en grano"
                autoFocus
                onKeyDown={(e) => { if (e.key === "Enter") handleCreate(); }}
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label className="block text-sm text-muted mb-1">Unidad de medida</label>
              <select
                value={createUnidad}
                onChange={(e) => setCreateUnidad(e.target.value as "g" | "ml" | "pza")}
                className={INPUT_CLS}
              >
                <option value="g">Peso (gramos/kilos)</option>
                <option value="ml">Volumen (ml/litros)</option>
                <option value="pza">Piezas (unidades)</option>
              </select>
              <p className="text-xs text-muted mt-1">
                Elige cómo se mide este insumo. Las compras y recetas usarán esta medida.
              </p>
            </div>

            {createError && <p className="text-error text-sm">{createError}</p>}

            <div className="flex gap-3 pt-1">
              <button
                onClick={() => setShowCreate(false)}
                className="flex-1 px-4 py-2 border border-surface-2 text-text-strong font-medium text-sm rounded-xl hover:bg-surface-2 transition-colors duration-150 min-h-[40px]"
              >
                Cancelar
              </button>
              <button
                onClick={handleCreate}
                disabled={createSaving}
                className="flex-1 px-4 py-2 bg-[#F97316] hover:bg-[#EA6C0A] disabled:opacity-50 text-black font-semibold text-sm rounded-xl transition-colors duration-150 min-h-[40px]"
              >
                {createSaving ? "Guardando..." : "Crear"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {showEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-surface border border-surface-2 rounded-2xl w-full max-w-sm p-6 flex flex-col gap-4">
            <h3 className="text-lg font-semibold text-text-strong">Editar insumo</h3>

            <div>
              <label className="block text-sm text-muted mb-1">Nombre</label>
              <input
                type="text"
                value={editNombre}
                onChange={(e) => setEditNombre(e.target.value)}
                autoFocus
                onKeyDown={(e) => { if (e.key === "Enter") handleEdit(); }}
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label className="block text-sm text-muted mb-1">Unidad de medida</label>
              <p className="text-sm text-text-strong px-3 py-2 bg-surface-2 rounded-xl border border-border">
                {UNIDAD_LABELS[editUnidad] ?? editUnidad}
              </p>
              <p className="text-xs text-muted mt-1">La unidad no se puede cambiar.</p>
            </div>

            {editError && <p className="text-error text-sm">{editError}</p>}

            <div className="flex gap-3 pt-1">
              <button
                onClick={() => setShowEdit(false)}
                className="flex-1 px-4 py-2 border border-surface-2 text-text-strong font-medium text-sm rounded-xl hover:bg-surface-2 transition-colors duration-150 min-h-[40px]"
              >
                Cancelar
              </button>
              <button
                onClick={handleEdit}
                disabled={editSaving}
                className="flex-1 px-4 py-2 bg-[#F97316] hover:bg-[#EA6C0A] disabled:opacity-50 text-black font-semibold text-sm rounded-xl transition-colors duration-150 min-h-[40px]"
              >
                {editSaving ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
