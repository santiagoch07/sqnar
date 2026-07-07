"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2, PackageX, UtensilsCrossed, Plus, X } from "lucide-react";
import { formatMXN } from "@/lib/format";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import Modal from "@/components/ui/Modal";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Spinner from "@/components/ui/Spinner";

// ─── Types ────────────────────────────────────────────────────────────────────

type Categoria = { id: string; nombre: string };

type Producto = {
  id: string;
  nombre: string;
  precio: number;
  costo: number;
  categoria_id: string | null;
  categoria_nombre: string | null;
  disponible: boolean;
  tiene_receta: boolean;
  costo_calculado: number | null;
  cvu_completo: boolean;
};

type InsumoFull = {
  id: string;
  nombre: string;
  unidad: "g" | "ml" | "pza";
  precio_unitario: number | null;
};

type RecetaItem = {
  insumo_id: string;
  cantidad_usada: number | "";
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

const EMPTY = {
  nombre: "",
  precio_pesos: "",
  costo_pesos: "0",
  categoria_id: "" as string,
  nueva_categoria: "",
  disponible: true,
};

function calcMargen(precio: number, costo: number): string {
  if (precio === 0) return "—";
  return (((precio - costo) / precio) * 100).toFixed(1) + "%";
}

function costoEfectivo(p: Producto): number {
  return p.tiene_receta && p.costo_calculado !== null ? p.costo_calculado : p.costo;
}

/** Formats centavos per base unit for recipe display: $0.17/g, $0.028/ml */
function formatPU(centavos: number, unidad: string): string {
  const pesos = centavos / 100;
  const decimals = pesos < 0.1 ? 3 : 2;
  return `$${pesos.toFixed(decimals)}/${unidad}`;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function AdminProductosPage() {
  const router = useRouter();
  const [productos, setProductos] = useState<Producto[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [filtro, setFiltro] = useState("Todos");
  const [loading, setLoading] = useState(true);

  // Edit/create modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editando, setEditando] = useState<Producto | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Recipe modal
  const [recetaOpen, setRecetaOpen] = useState(false);
  const [recetaProducto, setRecetaProducto] = useState<Producto | null>(null);
  const [recetaItems, setRecetaItems] = useState<RecetaItem[]>([]);
  const [todosInsumos, setTodosInsumos] = useState<InsumoFull[]>([]);
  const [recetaLoading, setRecetaLoading] = useState(false);
  const [recetaSaving, setRecetaSaving] = useState(false);
  const [recetaError, setRecetaError] = useState("");

  // ── Data fetching ──────────────────────────────────────────────────────────

  const fetchData = useCallback(async () => {
    const [pr, cr] = await Promise.all([
      fetch("/api/productos", { cache: "no-store" }),
      fetch("/api/categorias", { cache: "no-store" }),
    ]);
    setProductos(await pr.json());
    setCategorias(await cr.json());
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // ── Edit / Create ──────────────────────────────────────────────────────────

  function abrirNuevo() {
    setEditando(null);
    setForm({ ...EMPTY });
    setError("");
    setModalOpen(true);
  }

  function abrirEditar(p: Producto) {
    setEditando(p);
    setForm({
      nombre: p.nombre,
      precio_pesos: String(p.precio / 100),
      costo_pesos: String(p.costo / 100),
      categoria_id: p.categoria_id ?? "",
      nueva_categoria: "",
      disponible: p.disponible,
    });
    setError("");
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      let categoriaId: string | null = form.categoria_id || null;
      if (form.categoria_id === "nueva" && form.nueva_categoria.trim()) {
        const r = await fetch("/api/categorias", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nombre: form.nueva_categoria.trim() }),
        });
        if (!r.ok) throw new Error((await r.json()).error ?? "Error al crear categoría");
        categoriaId = (await r.json()).id;
      }
      const payload = {
        nombre: form.nombre,
        precio_pesos: parseFloat(form.precio_pesos as string),
        costo_pesos: parseFloat(form.costo_pesos) || 0,
        categoria_id: categoriaId,
        disponible: form.disponible,
      };
      const res = await fetch(editando ? `/api/productos/${editando.id}` : "/api/productos", {
        method: editando ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Error al guardar");
      await fetchData();
      router.refresh();
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setSaving(false);
    }
  }

  async function toggleDisponible(p: Producto) {
    await fetch(`/api/productos/${p.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ disponible: !p.disponible }),
    });
    fetchData();
    router.refresh();
  }

  async function eliminar(p: Producto) {
    if (!confirm(`¿Eliminar "${p.nombre}"? Esta acción no se puede deshacer.`)) return;
    await fetch(`/api/productos/${p.id}`, { method: "DELETE" });
    fetchData();
    router.refresh();
  }

  // ── Recipe ─────────────────────────────────────────────────────────────────

  async function abrirReceta(p: Producto) {
    setRecetaProducto(p);
    setRecetaItems([]);
    setRecetaError("");
    setRecetaLoading(true);
    setRecetaOpen(true);

    const [insumosRes, recetaRes] = await Promise.all([
      fetch("/api/insumos", { cache: "no-store" }),
      fetch(`/api/productos/${p.id}/receta`, { cache: "no-store" }),
    ]);
    const [insumosData, recetaData] = await Promise.all([
      insumosRes.json(),
      recetaRes.json(),
    ]);

    setTodosInsumos(Array.isArray(insumosData) ? insumosData : []);
    setRecetaItems(
      Array.isArray(recetaData.items)
        ? recetaData.items.map((i: { insumo_id: string; cantidad_usada: number }) => ({
            insumo_id: i.insumo_id,
            cantidad_usada: i.cantidad_usada,
          }))
        : []
    );
    setRecetaLoading(false);
  }

  function agregarItemReceta() {
    const usados = new Set(recetaItems.map((i) => i.insumo_id));
    const disponibles = todosInsumos.filter((i) => !usados.has(i.id));
    if (disponibles.length === 0) return;
    setRecetaItems([...recetaItems, { insumo_id: disponibles[0].id, cantidad_usada: "" }]);
  }

  function cambiarInsumoItem(index: number, insumoId: string) {
    const updated = [...recetaItems];
    updated[index] = { ...updated[index], insumo_id: insumoId, cantidad_usada: "" };
    setRecetaItems(updated);
  }

  function cambiarCantidadItem(index: number, cantidad: string) {
    const updated = [...recetaItems];
    const num = parseFloat(cantidad);
    updated[index] = {
      ...updated[index],
      cantidad_usada: cantidad === "" ? "" : isNaN(num) ? "" : num,
    };
    setRecetaItems(updated);
  }

  function quitarItemReceta(index: number) {
    setRecetaItems(recetaItems.filter((_, i) => i !== index));
  }

  async function guardarReceta() {
    const items = recetaItems
      .filter((i) => i.insumo_id && i.cantidad_usada !== "" && Number(i.cantidad_usada) > 0)
      .map((i) => ({ insumo_id: i.insumo_id, cantidad_usada: Number(i.cantidad_usada) }));

    setRecetaSaving(true);
    setRecetaError("");
    const res = await fetch(`/api/productos/${recetaProducto!.id}/receta`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    setRecetaSaving(false);

    if (!res.ok) {
      const d = await res.json();
      setRecetaError(d.error ?? "Error al guardar");
      return;
    }
    setRecetaOpen(false);
    fetchData();
  }

  // ── Live CVU (client-side) ─────────────────────────────────────────────────

  const insumosMap = new Map(todosInsumos.map((i) => [i.id, i]));

  const cvuLive = (() => {
    const validItems = recetaItems.filter(
      (i) => i.insumo_id && i.cantidad_usada !== "" && Number(i.cantidad_usada) > 0
    );
    if (validItems.length === 0) return null;

    let total = 0;
    let completo = true;

    const lineas = validItems.map((item) => {
      const insumo = insumosMap.get(item.insumo_id);
      const pu = insumo?.precio_unitario ?? null;
      const cantidad = Number(item.cantidad_usada);
      const costo = pu !== null ? cantidad * pu : null;
      if (pu === null) completo = false;
      if (costo !== null) total += costo;
      return {
        nombre: insumo?.nombre ?? "—",
        unidad: insumo?.unidad ?? "?",
        cantidad,
        pu,
        costo,
      };
    });

    return {
      cvu: completo ? Math.round(total) : null,
      completo,
      lineas,
    };
  })();

  // ── Derived ────────────────────────────────────────────────────────────────

  const categoriasFiltro = [
    "Todos",
    ...Array.from(new Set(productos.map((p) => p.categoria_nombre ?? "Sin categoría"))),
  ];
  const productosFiltrados =
    filtro === "Todos"
      ? productos
      : productos.filter((p) => (p.categoria_nombre ?? "Sin categoría") === filtro);

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="h-full overflow-y-auto bg-bg">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">

        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <div>
            {!loading && (
              <p className="text-sm text-muted mt-0.5">{productos.length} productos registrados</p>
            )}
          </div>
          <Button variant="primary" size="md" onClick={abrirNuevo}>
            + Nuevo producto
          </Button>
        </div>

        {/* Filter pills */}
        {!loading && productos.length > 0 && (
          <div className="flex gap-2 flex-wrap">
            {categoriasFiltro.map((cat) => (
              <button key={cat} onClick={() => setFiltro(cat)}>
                <Badge variant={filtro === cat ? "accent" : "default"}>{cat}</Badge>
              </button>
            ))}
          </div>
        )}

        {loading && (
          <div className="flex justify-center py-20">
            <Spinner size={28} />
          </div>
        )}

        {!loading && productos.length === 0 && (
          <div className="flex flex-col items-center gap-4 py-20">
            <PackageX size={48} className="text-muted" />
            <p className="text-lg text-muted">Aún no tienes productos</p>
            <Button variant="primary" size="md" onClick={abrirNuevo}>
              Crear primer producto
            </Button>
          </div>
        )}

        {/* Product table */}
        {!loading && productosFiltrados.length > 0 && (
          <div className="border border-border rounded-xl overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border">
                  <th className="px-4 py-3 text-left text-xs text-muted uppercase tracking-widest font-medium">
                    Nombre
                  </th>
                  <th className="px-4 py-3 text-left text-xs text-muted uppercase tracking-widest font-medium">
                    Categoría
                  </th>
                  <th className="px-4 py-3 text-right text-xs text-muted uppercase tracking-widest font-medium">
                    Precio
                  </th>
                  <th className="px-4 py-3 text-right text-xs text-muted uppercase tracking-widest font-medium">
                    Costo
                  </th>
                  <th className="px-4 py-3 text-right text-xs text-muted uppercase tracking-widest font-medium">
                    Margen
                  </th>
                  <th className="px-4 py-3 text-center text-xs text-muted uppercase tracking-widest font-medium">
                    Estado
                  </th>
                  <th className="px-4 py-3 text-right text-xs text-muted uppercase tracking-widest font-medium">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody>
                {productosFiltrados.map((p) => {
                  const cef = costoEfectivo(p);
                  return (
                    <tr
                      key={p.id}
                      className="border-b border-border last:border-0 hover:bg-surface-2 transition-colors"
                    >
                      <td className="px-4 py-3 text-base font-medium text-text">{p.nombre}</td>
                      <td className="px-4 py-3">
                        {p.categoria_nombre ? (
                          <Badge variant="default">{p.categoria_nombre}</Badge>
                        ) : (
                          <span className="text-muted text-sm">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right text-base font-semibold text-text-strong">
                        {formatMXN(p.precio)}
                      </td>
                      {/* Costo column: shows CVU if recipe exists */}
                      <td className="px-4 py-3 text-right text-sm">
                        {p.tiene_receta ? (
                          <span className="inline-flex items-center gap-1.5 justify-end">
                            {p.costo_calculado !== null ? (
                              <>
                                <span className="text-text-strong font-medium">
                                  {formatMXN(p.costo_calculado)}
                                </span>
                                <span className="text-xs px-1.5 py-0.5 rounded-full bg-[#F97316]/20 text-[#F97316] font-semibold leading-none">
                                  auto
                                </span>
                              </>
                            ) : (
                              <>
                                <span className="text-muted">incompleto</span>
                                <span
                                  className="text-xs px-1.5 py-0.5 rounded-full bg-surface-2 text-muted cursor-help"
                                  title="Uno o más insumos no tienen compras registradas"
                                >
                                  ⚠
                                </span>
                              </>
                            )}
                          </span>
                        ) : (
                          <span className="text-muted">
                            {p.costo > 0 ? formatMXN(p.costo) : "—"}
                          </span>
                        )}
                      </td>
                      {/* Margen uses effective cost */}
                      <td className="px-4 py-3 text-right text-sm font-medium text-muted">
                        {cef > 0 ? calcMargen(p.precio, cef) : "—"}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button onClick={() => toggleDisponible(p)}>
                          <Badge variant={p.disponible ? "success" : "default"}>
                            {p.disponible ? "Disponible" : "Agotado"}
                          </Badge>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-3">
                          <button
                            onClick={() => abrirReceta(p)}
                            className="text-muted hover:text-[#F97316] transition-colors"
                            title="Editar receta"
                          >
                            <UtensilsCrossed size={16} />
                          </button>
                          <button
                            onClick={() => abrirEditar(p)}
                            className="text-muted hover:text-accent transition-colors"
                            title="Editar"
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            onClick={() => eliminar(p)}
                            className="text-muted hover:text-error transition-colors"
                            title="Eliminar"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Edit / Create Modal ─────────────────────────────────────────────── */}
      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editando ? "Editar producto" : "Nuevo producto"}
      >
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <p className="text-sm text-error bg-error/10 rounded-lg px-4 py-2">{error}</p>
          )}

          <Input
            label="Nombre *"
            type="text"
            value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
            required
            placeholder="Ej. Café americano"
          />

          <Input
            label="Precio (pesos) *"
            type="number"
            step="0.01"
            min="0"
            value={form.precio_pesos}
            onChange={(e) => setForm({ ...form, precio_pesos: e.target.value })}
            required
            placeholder="Ej. 35.00"
          />

          <Input
            label="Costo del producto (pesos)"
            type="number"
            step="0.01"
            min="0"
            value={form.costo_pesos}
            onChange={(e) => setForm({ ...form, costo_pesos: e.target.value })}
            placeholder="Ej. 15.00"
          />

          {parseFloat(form.precio_pesos) > 0 && (
            <p className="text-sm text-muted -mt-2">
              Margen estimado:{" "}
              <span className="font-semibold text-accent">
                {(
                  ((parseFloat(form.precio_pesos) - (parseFloat(form.costo_pesos) || 0)) /
                    parseFloat(form.precio_pesos)) *
                  100
                ).toFixed(1)}
                %
              </span>
            </p>
          )}

          <Select
            label="Categoría"
            value={form.categoria_id}
            onChange={(e) =>
              setForm({ ...form, categoria_id: e.target.value, nueva_categoria: "" })
            }
          >
            <option value="">Sin categoría</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
            <option value="nueva">+ Nueva categoría…</option>
          </Select>

          {form.categoria_id === "nueva" && (
            <Input
              label="Nombre de nueva categoría *"
              type="text"
              value={form.nueva_categoria}
              onChange={(e) => setForm({ ...form, nueva_categoria: e.target.value })}
              required
              autoFocus
              placeholder="Ej. Bebidas calientes"
            />
          )}

          <label className="flex items-center gap-3 cursor-pointer">
            <div
              onClick={() => setForm({ ...form, disponible: !form.disponible })}
              className={`w-10 h-6 rounded-full transition-colors relative ${
                form.disponible ? "bg-accent" : "bg-surface-2"
              }`}
            >
              <span
                className={`absolute top-1 w-4 h-4 bg-black rounded-full transition-transform ${
                  form.disponible ? "translate-x-5" : "translate-x-1"
                }`}
              />
            </div>
            <span className="text-sm font-medium text-muted">Disponible en caja</span>
          </label>

          <div className="flex gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="lg"
              className="flex-1"
              onClick={() => setModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="lg" className="flex-1" disabled={saving}>
              {saving ? <Spinner size={16} /> : editando ? "Guardar cambios" : "Crear producto"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ── Recipe Modal ────────────────────────────────────────────────────── */}
      <Modal
        open={recetaOpen}
        onClose={() => !recetaSaving && setRecetaOpen(false)}
        title={`Receta — ${recetaProducto?.nombre ?? ""}`}
      >
        <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
          {recetaLoading ? (
            <div className="flex justify-center py-8">
              <Spinner size={24} />
            </div>
          ) : todosInsumos.length === 0 ? (
            <div className="text-center py-6 space-y-3">
              <p className="text-muted text-sm">
                No tienes insumos registrados todavía.
              </p>
              <a
                href="/compras/insumos"
                onClick={() => setRecetaOpen(false)}
                className="text-[#F97316] text-sm hover:underline"
              >
                Crear insumos →
              </a>
            </div>
          ) : (
            <>
              {/* Recipe rows */}
              <div className="space-y-2">
                {recetaItems.length === 0 && (
                  <p className="text-muted text-sm text-center py-2">
                    Sin insumos — agrega uno para calcular el CVU.
                  </p>
                )}
                {recetaItems.map((item, idx) => {
                  const usadosExcSelf = new Set(
                    recetaItems.filter((_, i) => i !== idx).map((i) => i.insumo_id)
                  );
                  const opcionesDisp = todosInsumos.filter(
                    (i) => !usadosExcSelf.has(i.id) || i.id === item.insumo_id
                  );
                  const insumoSel = insumosMap.get(item.insumo_id);
                  return (
                    <div key={idx} className="flex items-center gap-2">
                      {/* Insumo select */}
                      <select
                        value={item.insumo_id}
                        onChange={(e) => cambiarInsumoItem(idx, e.target.value)}
                        className="flex-1 bg-surface-2 border border-border rounded-xl px-3 py-2 text-sm text-text-strong focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 focus:ring-offset-bg min-w-0"
                      >
                        {opcionesDisp.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.nombre}
                          </option>
                        ))}
                      </select>
                      {/* Quantity input */}
                      <input
                        type="number"
                        value={item.cantidad_usada}
                        onChange={(e) => cambiarCantidadItem(idx, e.target.value)}
                        placeholder="0"
                        min="0"
                        step="any"
                        className="w-20 bg-surface-2 border border-border rounded-xl px-3 py-2 text-sm text-text-strong focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 focus:ring-offset-bg text-right"
                      />
                      {/* Unit badge */}
                      <span className="text-xs text-muted w-6 shrink-0 text-center">
                        {insumoSel?.unidad ?? ""}
                      </span>
                      {/* Remove */}
                      <button
                        onClick={() => quitarItemReceta(idx)}
                        className="text-muted hover:text-error transition-colors shrink-0"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Add item button */}
              {recetaItems.length < todosInsumos.length && (
                <button
                  onClick={agregarItemReceta}
                  className="flex items-center gap-1.5 text-sm text-muted hover:text-text-strong transition-colors"
                >
                  <Plus size={14} />
                  Agregar insumo
                </button>
              )}

              {/* CVU summary */}
              {cvuLive && cvuLive.lineas.length > 0 && (
                <div className="mt-4 border-t border-surface-2 pt-4 space-y-1.5">
                  <p className="text-xs text-muted uppercase tracking-wider mb-2">
                    Desglose de costos
                  </p>
                  {cvuLive.lineas.map((l, i) => (
                    <div key={i} className="flex items-center justify-between text-sm">
                      <span className="text-muted flex items-center gap-1.5">
                        <span className="text-text">{l.nombre}</span>
                        <span className="text-muted">
                          {l.cantidad} {l.unidad}
                        </span>
                        {l.pu !== null ? (
                          <span className="text-muted">× {formatPU(l.pu, l.unidad)}</span>
                        ) : (
                          <span className="text-amber-500 text-xs">Sin precio</span>
                        )}
                      </span>
                      <span className={l.costo !== null ? "text-text" : "text-muted"}>
                        {l.costo !== null ? formatMXN(l.costo) : "—"}
                      </span>
                    </div>
                  ))}
                  <div className="border-t border-surface-2 pt-2 flex items-center justify-between">
                    <span className="text-sm font-semibold text-text-strong">CVU</span>
                    {cvuLive.cvu !== null ? (
                      <span className="text-base font-bold text-text-strong">
                        {formatMXN(cvuLive.cvu)}
                      </span>
                    ) : (
                      <span className="text-sm text-amber-500">(incompleto — falta precio)</span>
                    )}
                  </div>
                </div>
              )}

              {recetaError && (
                <p className="text-error text-sm">{recetaError}</p>
              )}

              <div className="flex gap-3 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  className="flex-1"
                  onClick={() => setRecetaOpen(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  className="flex-1"
                  onClick={guardarReceta}
                  disabled={recetaSaving}
                >
                  {recetaSaving ? <Spinner size={16} /> : "Guardar receta"}
                </Button>
              </div>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
