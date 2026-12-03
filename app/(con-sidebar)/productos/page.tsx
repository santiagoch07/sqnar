"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Pencil, Trash2, PackageX, Plus, X, AlertTriangle } from "lucide-react";
import { formatMXN, formatPrecioInsumo } from "@/lib/format";
import { calcularCostoReceta } from "@/lib/inventario";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import Modal from "@/components/ui/Modal";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Spinner from "@/components/ui/Spinner";
import type { ProductoInsumo, InsumoProveedor, Insumo } from "@/lib/types";

type Categoria = { id: string; nombre: string };

type InsumoOption = Insumo & {
  proveedor_principal: { id: string | null; nombre: string | null; precio_actual_centavos: number } | null;
  total_proveedores: number;
};

type EstadoProducto = "disponible" | "warning" | "desactivado";

type RecetaLinea = {
  insumo_id: string;
  nombre: string | null;
  unidad_medida: string | null;
  cantidad_requerida: number;
};

type Producto = {
  id: string; nombre: string; precio: number; costo: number;
  categoria_id: string | null; categoria_nombre: string | null; disponible: boolean;
  estado: EstadoProducto;
  receta: RecetaLinea[];
};

type RecetaFormRow = { insumo_id: string; cantidad_requerida: string };

const ESTADO_CONFIG: Record<EstadoProducto, { label: string; variant: "success" | "warning" | "default" }> = {
  disponible:  { label: "Disponible",        variant: "success" },
  warning:     { label: "⚠️ Insumos bajos",  variant: "warning" },
  desactivado: { label: "Desactivado",       variant: "default" },
};

const EMPTY = {
  nombre: "", precio_pesos: "", categoria_id: "" as string, nueva_categoria: "", disponible: true,
  receta: [{ insumo_id: "", cantidad_requerida: "" }] as RecetaFormRow[],
};

function calcMargen(precio: number, costo: number): string {
  if (precio === 0) return "—";
  return ((precio - costo) / precio * 100).toFixed(1) + "%";
}

function construirRecetaParaCalculo(rows: RecetaFormRow[]): ProductoInsumo[] {
  return rows
    .filter((r) => r.insumo_id && parseFloat(r.cantidad_requerida) > 0)
    .map((r) => ({
      id: "",
      producto_id: "",
      insumo_id: r.insumo_id,
      cantidad_requerida: parseFloat(r.cantidad_requerida),
      created_at: "",
    }));
}

function construirInsumoProveedoresSinteticos(insumos: InsumoOption[]): InsumoProveedor[] {
  return insumos
    .filter((i) => i.proveedor_principal)
    .map((i) => ({
      id: i.proveedor_principal!.id ?? "",
      insumo_id: i.id,
      proveedor_id: i.proveedor_principal!.id ?? "",
      es_principal: true,
      precio_actual_centavos: i.proveedor_principal!.precio_actual_centavos,
      created_at: "",
    }));
}

export default function AdminProductosPage() {
  const router = useRouter();
  const [productos, setProductos]   = useState<Producto[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [insumosDisponibles, setInsumosDisponibles] = useState<InsumoOption[]>([]);
  const [filtro, setFiltro]         = useState("Todos");
  const [modalOpen, setModalOpen]   = useState(false);
  const [editando, setEditando]     = useState<Producto | null>(null);
  const [form, setForm]             = useState({ ...EMPTY });
  const [saving, setSaving]         = useState(false);
  const [error, setError]           = useState("");
  const [loading, setLoading]       = useState(true);

  const fetchData = useCallback(async () => {
    const [pr, cr, ir] = await Promise.all([
      fetch("/api/productos", { cache: "no-store" }),
      fetch("/api/categorias", { cache: "no-store" }),
      fetch("/api/insumos", { cache: "no-store" }),
    ]);
    setProductos(await pr.json());
    setCategorias(await cr.json());
    setInsumosDisponibles(await ir.json());
    setLoading(false);
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const insumoProveedoresSint = useMemo(
    () => construirInsumoProveedoresSinteticos(insumosDisponibles),
    [insumosDisponibles]
  );
  const recetaParaCalculo = useMemo(() => construirRecetaParaCalculo(form.receta), [form.receta]);
  const { costoCentavos, insumosSinPrecio } = useMemo(
    () => calcularCostoReceta(recetaParaCalculo, insumosDisponibles, insumoProveedoresSint),
    [recetaParaCalculo, insumosDisponibles, insumoProveedoresSint]
  );

  function abrirNuevo() {
    setEditando(null); setForm({ ...EMPTY, receta: [{ insumo_id: "", cantidad_requerida: "" }] }); setError(""); setModalOpen(true);
  }
  function abrirEditar(p: Producto) {
    setEditando(p);
    setForm({
      nombre: p.nombre,
      precio_pesos: String(p.precio / 100),
      categoria_id: p.categoria_id ?? "",
      nueva_categoria: "",
      disponible: p.disponible,
      receta: p.receta.length > 0
        ? p.receta.map((r) => ({ insumo_id: r.insumo_id, cantidad_requerida: String(r.cantidad_requerida) }))
        : [{ insumo_id: "", cantidad_requerida: "" }],
    });
    setError(""); setModalOpen(true);
  }

  function actualizarFilaReceta(index: number, cambios: Partial<RecetaFormRow>) {
    setForm((f) => ({
      ...f,
      receta: f.receta.map((r, i) => (i === index ? { ...r, ...cambios } : r)),
    }));
  }
  function agregarFilaReceta() {
    setForm((f) => ({ ...f, receta: [...f.receta, { insumo_id: "", cantidad_requerida: "" }] }));
  }
  function quitarFilaReceta(index: number) {
    setForm((f) => ({ ...f, receta: f.receta.filter((_, i) => i !== index) }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault(); setSaving(true); setError("");
    try {
      const recetaValida = form.receta.filter(
        (r) => r.insumo_id && parseFloat(r.cantidad_requerida) > 0
      );
      if (recetaValida.length === 0) {
        throw new Error("Agrega al menos un insumo a la receta, con cantidad válida");
      }

      let categoriaId: string | null = form.categoria_id || null;
      if (form.categoria_id === "nueva" && form.nueva_categoria.trim()) {
        const r = await fetch("/api/categorias", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nombre: form.nueva_categoria.trim() }) });
        if (!r.ok) throw new Error((await r.json()).error ?? "Error al crear categoría");
        categoriaId = (await r.json()).id;
      }
      const payload = {
        nombre: form.nombre,
        precio_pesos: parseFloat(form.precio_pesos as string),
        categoria_id: categoriaId,
        disponible: form.disponible,
        receta: recetaValida.map((r) => ({
          insumo_id: r.insumo_id,
          cantidad_requerida: parseFloat(r.cantidad_requerida),
        })),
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
    } finally { setSaving(false); }
  }

  async function toggleDisponible(p: Producto) {
    await fetch(`/api/productos/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ disponible: !p.disponible }) });
    fetchData();
    router.refresh();
  }

  async function eliminar(p: Producto) {
    if (!confirm(`¿Eliminar "${p.nombre}"? Esta acción no se puede deshacer.`)) return;
    await fetch(`/api/productos/${p.id}`, { method: "DELETE" });
    fetchData();
    router.refresh();
  }

  const categoriasFiltro = ["Todos", ...Array.from(new Set(productos.map((p) => p.categoria_nombre ?? "Sin categoría")))];
  const productosFiltrados = filtro === "Todos" ? productos : productos.filter((p) => (p.categoria_nombre ?? "Sin categoría") === filtro);

  const precioPreviewCentavos = parseFloat(form.precio_pesos) > 0 ? Math.round(parseFloat(form.precio_pesos) * 100) : 0;

  return (
    <div className="h-full overflow-y-auto bg-bg">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">

        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <div>
            {!loading && <p className="text-sm text-muted mt-0.5">{productos.length} productos registrados</p>}
          </div>
          <Button variant="primary" size="md" onClick={abrirNuevo}>
            + Nuevo producto
          </Button>
        </div>

        {/* Pills de filtro */}
        {!loading && productos.length > 0 && (
          <div className="flex gap-2 flex-wrap">
            {categoriasFiltro.map((cat) => (
              <button key={cat} onClick={() => setFiltro(cat)}>
                <Badge variant={filtro === cat ? "accent" : "default"}>{cat}</Badge>
              </button>
            ))}
          </div>
        )}

        {/* Estado de carga */}
        {loading && (
          <div className="flex justify-center py-20"><Spinner size={28} /></div>
        )}

        {/* Empty state */}
        {!loading && productos.length === 0 && (
          <div className="flex flex-col items-center gap-4 py-20">
            <PackageX size={48} className="text-muted" />
            <p className="text-lg text-muted">Aún no tienes productos</p>
            <Button variant="primary" size="md" onClick={abrirNuevo}>Crear primer producto</Button>
          </div>
        )}

        {/* Tabla */}
        {!loading && productosFiltrados.length > 0 && (
          <div className="border border-border rounded-xl overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border">
                  <th className="px-4 py-3 text-left text-xs text-muted uppercase tracking-widest font-medium">Nombre</th>
                  <th className="px-4 py-3 text-left text-xs text-muted uppercase tracking-widest font-medium">Categoría</th>
                  <th className="px-4 py-3 text-right text-xs text-muted uppercase tracking-widest font-medium">Precio</th>
                  <th className="px-4 py-3 text-right text-xs text-muted uppercase tracking-widest font-medium">Costo</th>
                  <th className="px-4 py-3 text-right text-xs text-muted uppercase tracking-widest font-medium">Margen</th>
                  <th className="px-4 py-3 text-center text-xs text-muted uppercase tracking-widest font-medium">Estado</th>
                  <th className="px-4 py-3 text-right text-xs text-muted uppercase tracking-widest font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {productosFiltrados.map((p) => (
                  <tr key={p.id} className="border-b border-border last:border-0 hover:bg-surface-2 transition-colors">
                    <td className="px-4 py-3 text-base font-medium text-text">{p.nombre}</td>
                    <td className="px-4 py-3">
                      {p.categoria_nombre
                        ? <Badge variant="default">{p.categoria_nombre}</Badge>
                        : <span className="text-muted text-sm">—</span>}
                    </td>
                    <td className="px-4 py-3 text-right text-base font-semibold text-text-strong">
                      {formatMXN(p.precio)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <p className="text-sm text-muted">{formatMXN(p.costo)}</p>
                      <p className="text-[10px] text-muted/70 uppercase tracking-wider">calculado</p>
                    </td>
                    <td className="px-4 py-3 text-right text-sm font-medium text-muted">
                      {calcMargen(p.precio, p.costo)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button onClick={() => toggleDisponible(p)}>
                        <Badge variant={ESTADO_CONFIG[p.estado].variant}>{ESTADO_CONFIG[p.estado].label}</Badge>
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-3">
                        <button onClick={() => abrirEditar(p)} className="text-muted hover:text-accent transition-colors" title="Editar">
                          <Pencil size={16} />
                        </button>
                        <button onClick={() => eliminar(p)} className="text-muted hover:text-error transition-colors" title="Eliminar">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal crear/editar */}
      <Modal open={modalOpen} onClose={() => !saving && setModalOpen(false)} title={editando ? "Editar producto" : "Nuevo producto"} maxWidth="lg">
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          {error && <p className="text-sm text-error bg-error/10 rounded-lg px-4 py-2">{error}</p>}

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
            type="number" step="0.01" min="0"
            value={form.precio_pesos}
            onChange={(e) => setForm({ ...form, precio_pesos: e.target.value })}
            required
            placeholder="Ej. 35.00"
          />

          <Select
            label="Categoría"
            value={form.categoria_id}
            onChange={(e) => setForm({ ...form, categoria_id: e.target.value, nueva_categoria: "" })}
          >
            <option value="">Sin categoría</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>{c.nombre}</option>
            ))}
            <option value="nueva">+ Nueva categoría…</option>
          </Select>

          {form.categoria_id === "nueva" && (
            <Input
              label="Nombre de nueva categoría *"
              type="text"
              value={form.nueva_categoria}
              onChange={(e) => setForm({ ...form, nueva_categoria: e.target.value })}
              required autoFocus
              placeholder="Ej. Bebidas calientes"
            />
          )}

          {/* Receta de insumos */}
          <div className="space-y-2 pt-2 border-t border-border">
            <p className="text-sm font-medium text-muted pt-2">Receta de insumos *</p>

            {insumosDisponibles.length === 0 ? (
              <p className="text-sm text-muted bg-surface-2 rounded-lg px-4 py-3">
                Aún no tienes insumos registrados.{" "}
                <Link href="/inventario" className="text-accent hover:underline">Crea uno en Inventario →</Link>
              </p>
            ) : (
              <div className="space-y-2">
                {form.receta.map((fila, i) => {
                  const insumoSeleccionado = insumosDisponibles.find((ins) => ins.id === fila.insumo_id);
                  return (
                    <div key={i} className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <Select
                          value={fila.insumo_id}
                          onChange={(e) => actualizarFilaReceta(i, { insumo_id: e.target.value })}
                        >
                          <option value="">Selecciona un insumo…</option>
                          {insumosDisponibles.map((ins) => (
                            <option key={ins.id} value={ins.id}>
                              {ins.nombre} {ins.proveedor_principal
                                ? `— ${formatPrecioInsumo(ins.proveedor_principal.precio_actual_centavos, ins.unidad_medida)}`
                                : "(sin proveedor)"}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 w-32">
                        <Input
                          type="number" step="any" min="0"
                          value={fila.cantidad_requerida}
                          onChange={(e) => actualizarFilaReceta(i, { cantidad_requerida: e.target.value })}
                          placeholder="Cant."
                        />
                        {insumoSeleccionado && (
                          <span className="text-xs text-muted shrink-0">{insumoSeleccionado.unidad_medida}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => quitarFilaReceta(i)}
                        className="text-muted hover:text-error transition-colors p-2 shrink-0"
                        title="Quitar insumo"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  );
                })}

                <Button type="button" variant="secondary" size="sm" onClick={agregarFilaReceta}>
                  <Plus size={14} /> Agregar insumo
                </Button>
              </div>
            )}
          </div>

          {/* Costo calculado */}
          <div className="bg-surface-2 rounded-lg p-4 space-y-1">
            <p className="text-xs text-muted uppercase tracking-wider">Costo calculado</p>
            <p className="text-3xl font-semibold text-text-strong">{formatMXN(costoCentavos)}</p>
            {insumosSinPrecio.length > 0 && (
              <p className="flex items-start gap-1.5 text-xs text-orange-400 pt-1">
                <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                Sin proveedor principal: {insumosSinPrecio.join(", ")} — no se suma al costo
              </p>
            )}
          </div>

          {precioPreviewCentavos > 0 && (
            <p className="text-sm text-muted -mt-2">
              Margen estimado:{" "}
              <span className="font-semibold text-accent">
                {(((precioPreviewCentavos - costoCentavos) / precioPreviewCentavos) * 100).toFixed(1)}%
              </span>
            </p>
          )}

          <label className="flex items-center gap-3 cursor-pointer">
            <div
              onClick={() => setForm({ ...form, disponible: !form.disponible })}
              className={`w-10 h-6 rounded-full transition-colors relative ${form.disponible ? "bg-accent" : "bg-surface-2"}`}
            >
              <span className={`absolute top-1 w-4 h-4 bg-black rounded-full transition-transform ${form.disponible ? "translate-x-5" : "translate-x-1"}`} />
            </div>
            <span className="text-sm font-medium text-muted">Disponible en caja</span>
          </label>

          <div className="flex gap-3 pt-2">
            <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="lg" className="flex-1" disabled={saving}>
              {saving ? <Spinner size={16} /> : editando ? "Guardar cambios" : "Crear producto"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
