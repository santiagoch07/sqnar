"use client";

import { useEffect, useState, useCallback } from "react";
import { Boxes, Truck, ArrowUp, ArrowDown, Minus, Plus, Pencil, Trash2, X } from "lucide-react";
import { formatPrecioInsumo, formatFechaEspanol } from "@/lib/format";
import { UNIDADES_BASE, presentacionComercial } from "@/lib/inventario";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import Modal from "@/components/ui/Modal";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Spinner from "@/components/ui/Spinner";

type ProveedorPrincipal = {
  id: string | null;
  nombre: string | null;
  precio_actual_centavos: number;
} | null;

type Empaque = { id: string; nombre: string; factor_conversion: number };

type Insumo = {
  id: string;
  nombre: string;
  unidad_medida: string;
  cantidad_actual: number;
  punto_reorden: number;
  proveedor_principal: ProveedorPrincipal;
  total_proveedores: number;
  empaques: Empaque[];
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

type ProveedorCatalogo = { id: string; nombre: string };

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

const UNIDAD_LABEL: Record<string, string> = {
  g: "Gramos (g) — café, azúcar, harina",
  ml: "Mililitros (ml) — leche, jarabes",
  pza: "Piezas (pza) — vasos, tapas, panes",
};

function fillPct(insumo: Insumo): number {
  if (insumo.punto_reorden <= 0) return insumo.cantidad_actual > 0 ? 100 : 0;
  const pct = (insumo.cantidad_actual / (insumo.punto_reorden * 2)) * 100;
  return Math.max(0, Math.min(100, pct));
}

function formatCantidad(cantidad: number): string {
  return Number.isInteger(cantidad) ? String(cantidad) : cantidad.toFixed(2);
}

async function leerError(res: Response, porDefecto: string): Promise<string> {
  const data = await res.json().catch(() => null);
  return data?.error ?? porDefecto;
}

// ── Formulario de insumo (alta y edición) ────────────────────────────────────

type FilaEmpaque = { nombre: string; contenido: string };

type FormInsumo = {
  nombre: string;
  unidad: string;
  puntoReorden: string;
  empaques: FilaEmpaque[];
  // Solo en alta: proveedor inicial opcional.
  proveedorNombre: string;
  proveedorPresentacion: string; // "comercial" o índice de la fila de empaque
  proveedorCosto: string;
};

const FORM_VACIO: FormInsumo = {
  nombre: "",
  unidad: "g",
  puntoReorden: "",
  empaques: [],
  proveedorNombre: "",
  proveedorPresentacion: "comercial",
  proveedorCosto: "",
};

// ── Formulario de proveedor dentro del detalle ───────────────────────────────

type FormProveedor = { nombre: string; presentacion: string; costo: string; principal: boolean };

const FORM_PROVEEDOR_VACIO: FormProveedor = {
  nombre: "",
  presentacion: "comercial",
  costo: "",
  principal: false,
};

export default function InsumosPage() {
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [catalogoProveedores, setCatalogoProveedores] = useState<ProveedorCatalogo[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorCarga, setErrorCarga] = useState("");

  // Alta / edición
  const [formAbierto, setFormAbierto] = useState(false);
  const [editando, setEditando] = useState<Insumo | null>(null);
  const [form, setForm] = useState<FormInsumo>({ ...FORM_VACIO });
  const [guardandoForm, setGuardandoForm] = useState(false);
  const [errorForm, setErrorForm] = useState("");
  const [confirmarBorrado, setConfirmarBorrado] = useState(false);

  // Detalle de proveedores
  const [detalleAbierto, setDetalleAbierto] = useState<Insumo | null>(null);
  const [proveedores, setProveedores] = useState<ProveedorDetalle[]>([]);
  const [cargandoProveedores, setCargandoProveedores] = useState(false);
  const [formProveedor, setFormProveedor] = useState<FormProveedor | null>(null);
  const [guardandoProveedor, setGuardandoProveedor] = useState(false);
  const [errorProveedor, setErrorProveedor] = useState("");

  // Ajuste manual
  const [ajusteAbierto, setAjusteAbierto] = useState<Insumo | null>(null);
  const [delta, setDelta] = useState("");
  const [motivo, setMotivo] = useState("");
  const [guardandoAjuste, setGuardandoAjuste] = useState(false);
  const [errorAjuste, setErrorAjuste] = useState("");

  const fetchInsumos = useCallback(async () => {
    const [resInsumos, resProveedores] = await Promise.all([
      fetch("/api/insumos", { cache: "no-store" }),
      fetch("/api/proveedores", { cache: "no-store" }),
    ]);

    if (!resInsumos.ok) {
      setErrorCarga(await leerError(resInsumos, "No se pudieron cargar los insumos"));
      setLoading(false);
      return;
    }

    setErrorCarga("");
    setInsumos(await resInsumos.json());
    if (resProveedores.ok) setCatalogoProveedores(await resProveedores.json());
    setLoading(false);
  }, []);

  useEffect(() => { fetchInsumos(); }, [fetchInsumos]);

  // ── Alta / edición ─────────────────────────────────────────────────────────

  function abrirNuevo() {
    setEditando(null);
    setForm({ ...FORM_VACIO, empaques: [] });
    setErrorForm("");
    setConfirmarBorrado(false);
    setFormAbierto(true);
  }

  function abrirEdicion(insumo: Insumo) {
    setEditando(insumo);
    setForm({
      ...FORM_VACIO,
      nombre: insumo.nombre,
      unidad: insumo.unidad_medida,
      puntoReorden: String(insumo.punto_reorden),
      empaques: insumo.empaques.map((e) => ({ nombre: e.nombre, contenido: String(e.factor_conversion) })),
    });
    setErrorForm("");
    setConfirmarBorrado(false);
    setFormAbierto(true);
  }

  function actualizarEmpaque(i: number, cambios: Partial<FilaEmpaque>) {
    setForm((f) => ({
      ...f,
      empaques: f.empaques.map((fila, idx) => (idx === i ? { ...fila, ...cambios } : fila)),
    }));
  }

  function quitarEmpaque(i: number) {
    setForm((f) => ({
      ...f,
      empaques: f.empaques.filter((_, idx) => idx !== i),
      // La presentación del proveedor apunta por índice; al quitar una fila se regresa a la comercial.
      proveedorPresentacion: "comercial",
    }));
  }

  async function guardarInsumo(e: React.FormEvent) {
    e.preventDefault();

    const puntoReorden = form.puntoReorden.trim() === "" ? 0 : parseFloat(form.puntoReorden);
    if (Number.isNaN(puntoReorden) || puntoReorden < 0) {
      setErrorForm("El punto de reorden no puede ser negativo");
      return;
    }

    const empaques = [];
    for (const fila of form.empaques) {
      if (!fila.nombre.trim() && !fila.contenido.trim()) continue; // fila vacía: se ignora
      const contenido = parseFloat(fila.contenido);
      if (!fila.nombre.trim() || Number.isNaN(contenido) || contenido <= 0) {
        setErrorForm("Cada presentación necesita nombre y un contenido mayor a 0");
        return;
      }
      empaques.push({ nombre: fila.nombre.trim(), factor_conversion: contenido });
    }

    let res: Response;

    if (editando) {
      setGuardandoForm(true);
      res = await fetch(`/api/insumos/${editando.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: form.nombre.trim(), punto_reorden: puntoReorden, empaques }),
      });
    } else {
      const proveedorEntradas = [];
      if (form.proveedorNombre.trim()) {
        const costo = parseFloat(form.proveedorCosto);
        if (Number.isNaN(costo) || costo <= 0) {
          setErrorForm("Captura cuánto te cobra el proveedor");
          return;
        }

        let factor = presentacionComercial(form.unidad).factor;
        if (form.proveedorPresentacion !== "comercial") {
          const fila = form.empaques[Number(form.proveedorPresentacion)];
          const contenido = fila ? parseFloat(fila.contenido) : NaN;
          if (Number.isNaN(contenido) || contenido <= 0) {
            setErrorForm("La presentación elegida para el proveedor no tiene contenido válido");
            return;
          }
          factor = contenido;
        }

        proveedorEntradas.push({
          nombre_proveedor: form.proveedorNombre.trim(),
          es_principal: true,
          factor_conversion: factor,
          cantidad_comprada: 1,
          costo_total_pesos: costo,
        });
      }

      setGuardandoForm(true);
      res = await fetch("/api/insumos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: form.nombre.trim(),
          unidad_medida: form.unidad,
          punto_reorden: puntoReorden,
          empaques,
          proveedor_entradas: proveedorEntradas,
        }),
      });
    }

    if (!res.ok) {
      setErrorForm(await leerError(res, "Error al guardar el insumo"));
      setGuardandoForm(false);
      return;
    }

    setGuardandoForm(false);
    setFormAbierto(false);
    await fetchInsumos();
  }

  async function eliminarInsumo() {
    if (!editando) return;
    setGuardandoForm(true);
    const res = await fetch(`/api/insumos/${editando.id}`, { method: "DELETE" });
    if (!res.ok) {
      setErrorForm(await leerError(res, "Error al eliminar el insumo"));
      setConfirmarBorrado(false);
      setGuardandoForm(false);
      return;
    }
    setGuardandoForm(false);
    setFormAbierto(false);
    await fetchInsumos();
  }

  // ── Detalle de proveedores ─────────────────────────────────────────────────

  async function cargarProveedores(insumoId: string) {
    setCargandoProveedores(true);
    const res = await fetch(`/api/insumos/${insumoId}/proveedores`, { cache: "no-store" });
    if (res.ok) {
      setProveedores(await res.json());
      setErrorProveedor("");
    } else {
      setProveedores([]);
      setErrorProveedor(await leerError(res, "No se pudieron cargar los proveedores"));
    }
    setCargandoProveedores(false);
  }

  async function abrirDetalle(insumo: Insumo) {
    setDetalleAbierto(insumo);
    setFormProveedor(null);
    setErrorProveedor("");
    await cargarProveedores(insumo.id);
  }

  function cerrarDetalle() {
    setDetalleAbierto(null);
    // El principal o su precio pudieron cambiar: refrescar las tarjetas.
    fetchInsumos();
  }

  async function guardarProveedor(e: React.FormEvent) {
    e.preventDefault();
    if (!detalleAbierto || !formProveedor) return;

    const costo = parseFloat(formProveedor.costo);
    if (!formProveedor.nombre.trim()) {
      setErrorProveedor("El nombre del proveedor es requerido");
      return;
    }
    if (Number.isNaN(costo) || costo <= 0) {
      setErrorProveedor("Captura cuánto te cobra");
      return;
    }

    const factor =
      formProveedor.presentacion === "comercial"
        ? presentacionComercial(detalleAbierto.unidad_medida).factor
        : detalleAbierto.empaques.find((emp) => emp.id === formProveedor.presentacion)?.factor_conversion;

    if (!factor) {
      setErrorProveedor("Elige una presentación");
      return;
    }

    setGuardandoProveedor(true);
    const res = await fetch(`/api/insumos/${detalleAbierto.id}/proveedores`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre_proveedor: formProveedor.nombre.trim(),
        es_principal: formProveedor.principal,
        factor_conversion: factor,
        cantidad_comprada: 1,
        costo_total_pesos: costo,
      }),
    });
    setGuardandoProveedor(false);

    if (!res.ok) {
      setErrorProveedor(await leerError(res, "Error al guardar el proveedor"));
      return;
    }

    setFormProveedor(null);
    await cargarProveedores(detalleAbierto.id);
  }

  async function hacerPrincipal(p: ProveedorDetalle) {
    if (!detalleAbierto) return;
    const res = await fetch(`/api/insumos/${detalleAbierto.id}/proveedores/${p.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ es_principal: true }),
    });
    if (!res.ok) {
      setErrorProveedor(await leerError(res, "Error al cambiar el proveedor principal"));
      return;
    }
    await cargarProveedores(detalleAbierto.id);
  }

  async function quitarProveedor(p: ProveedorDetalle) {
    if (!detalleAbierto) return;
    const res = await fetch(`/api/insumos/${detalleAbierto.id}/proveedores/${p.id}`, { method: "DELETE" });
    if (!res.ok) {
      setErrorProveedor(await leerError(res, "Error al quitar el proveedor"));
      return;
    }
    await cargarProveedores(detalleAbierto.id);
  }

  // ── Ajuste manual ──────────────────────────────────────────────────────────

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
      if (!res.ok) throw new Error(await leerError(res, "Error al guardar el ajuste"));
      setAjusteAbierto(null);
      await fetchInsumos();
    } catch (err) {
      setErrorAjuste(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setGuardandoAjuste(false);
    }
  }

  const comercialForm = presentacionComercial(form.unidad);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted">
          {loading ? " " : `${insumos.length} insumos registrados`}
        </p>
        <Button variant="primary" size="md" onClick={abrirNuevo}>
          <Plus size={18} /> Nuevo insumo
        </Button>
      </div>

      {errorCarga && (
        <p className="text-sm text-error bg-error/10 rounded-lg px-4 py-2">{errorCarga}</p>
      )}

      {loading && (
        <div className="flex justify-center py-20"><Spinner size={28} /></div>
      )}

      {!loading && !errorCarga && insumos.length === 0 && (
        <div className="flex flex-col items-center gap-4 py-20">
          <Boxes size={48} className="text-muted" />
          <p className="text-lg text-muted">Aún no tienes insumos registrados</p>
          <Button variant="primary" size="lg" onClick={abrirNuevo}>
            <Plus size={18} /> Registrar el primero
          </Button>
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
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant={cfg.badge}>{cfg.label}</Badge>
                    <button
                      onClick={() => abrirEdicion(insumo)}
                      aria-label={`Editar ${insumo.nombre}`}
                      className="text-muted hover:text-text transition-colors duration-150 p-1.5 rounded-lg hover:bg-surface-2"
                    >
                      <Pencil size={16} />
                    </button>
                  </div>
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
                      ? formatPrecioInsumo(insumo.proveedor_principal.precio_actual_centavos, insumo.unidad_medida)
                      : insumo.total_proveedores > 0
                      ? `${insumo.total_proveedores} proveedores`
                      : "Agregar"}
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

      {/* Modal alta / edición de insumo */}
      <Modal
        open={formAbierto}
        onClose={() => !guardandoForm && setFormAbierto(false)}
        title={editando ? `Editar — ${editando.nombre}` : "Nuevo insumo"}
        maxWidth="lg"
      >
        <form onSubmit={guardarInsumo} className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {errorForm && <p className="text-sm text-error bg-error/10 rounded-lg px-4 py-2">{errorForm}</p>}

          <Input
            label="Nombre *"
            type="text"
            value={form.nombre}
            onChange={(e) => setForm((f) => ({ ...f, nombre: e.target.value }))}
            placeholder="Ej. Café en grano"
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Select
                label="Unidad de medida *"
                value={form.unidad}
                disabled={!!editando}
                onChange={(e) => setForm((f) => ({ ...f, unidad: e.target.value }))}
              >
                {/* Un insumo viejo puede traer una unidad fuera del catálogo: se muestra tal cual. */}
                {editando && !(UNIDADES_BASE as readonly string[]).includes(form.unidad) && (
                  <option value={form.unidad}>{form.unidad}</option>
                )}
                {UNIDADES_BASE.map((u) => (
                  <option key={u} value={u}>{UNIDAD_LABEL[u]}</option>
                ))}
              </Select>
              {editando && (
                <p className="text-xs text-muted mt-1.5">No se puede cambiar: recetas y stock ya la usan.</p>
              )}
            </div>
            <Input
              label={`Avisar cuando queden (${form.unidad})`}
              type="number"
              step="any"
              min="0"
              value={form.puntoReorden}
              onChange={(e) => setForm((f) => ({ ...f, puntoReorden: e.target.value }))}
              placeholder="Ej. 500"
            />
          </div>

          <div className="space-y-3 pt-2 border-t border-border">
            <div>
              <p className="text-sm font-medium text-text">Presentaciones de compra</p>
              <p className="text-xs text-muted mt-0.5">
                Cómo viene cuando lo compras. Ej. &quot;Bolsa 900 g&quot; con contenido 900.
              </p>
            </div>

            {form.empaques.map((fila, i) => (
              <div key={i} className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <Input
                    type="text"
                    aria-label="Nombre de la presentación"
                    value={fila.nombre}
                    onChange={(e) => actualizarEmpaque(i, { nombre: e.target.value })}
                    placeholder="Bolsa 900 g"
                  />
                </div>
                <div className="w-32 shrink-0">
                  <Input
                    type="number"
                    step="any"
                    min="0"
                    aria-label={`Contenido en ${form.unidad}`}
                    value={fila.contenido}
                    onChange={(e) => actualizarEmpaque(i, { contenido: e.target.value })}
                    placeholder={`${form.unidad}`}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => quitarEmpaque(i)}
                  aria-label="Quitar presentación"
                  className="h-12 px-2 text-muted hover:text-error transition-colors duration-150"
                >
                  <X size={18} />
                </button>
              </div>
            ))}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setForm((f) => ({ ...f, empaques: [...f.empaques, { nombre: "", contenido: "" }] }))}
            >
              <Plus size={16} /> Agregar presentación
            </Button>
          </div>

          {!editando && (
            <div className="space-y-3 pt-2 border-t border-border">
              <div>
                <p className="text-sm font-medium text-text">Proveedor y precio (opcional)</p>
                <p className="text-xs text-muted mt-0.5">
                  Sin precio, el insumo no suma al costo de las recetas. Puedes agregarlo después.
                </p>
              </div>

              <Input
                label="Proveedor"
                type="text"
                list="catalogo-proveedores"
                value={form.proveedorNombre}
                onChange={(e) => setForm((f) => ({ ...f, proveedorNombre: e.target.value }))}
                placeholder="Ej. Tostadora del Norte"
              />

              {form.proveedorNombre.trim() && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Select
                    label="Precio por"
                    value={form.proveedorPresentacion}
                    onChange={(e) => setForm((f) => ({ ...f, proveedorPresentacion: e.target.value }))}
                  >
                    <option value="comercial">{comercialForm.nombre}</option>
                    {form.empaques.map((fila, i) =>
                      fila.nombre.trim() ? (
                        <option key={i} value={String(i)}>{fila.nombre}</option>
                      ) : null
                    )}
                  </Select>
                  <Input
                    label="Te cobra ($)"
                    type="number"
                    step="any"
                    min="0"
                    value={form.proveedorCosto}
                    onChange={(e) => setForm((f) => ({ ...f, proveedorCosto: e.target.value }))}
                    placeholder="Ej. 320"
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={() => setFormAbierto(false)} disabled={guardandoForm}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="lg" className="flex-1" disabled={guardandoForm}>
              {guardandoForm ? <Spinner size={16} /> : editando ? "Guardar cambios" : "Crear insumo"}
            </Button>
          </div>

          {editando && (
            <div className="pt-4 border-t border-border">
              {confirmarBorrado ? (
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm text-muted">¿Eliminar {editando.nombre}? No se puede deshacer.</p>
                  <div className="flex gap-2 shrink-0">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmarBorrado(false)}>
                      No
                    </Button>
                    <Button type="button" variant="danger" size="sm" onClick={eliminarInsumo} disabled={guardandoForm}>
                      Sí, eliminar
                    </Button>
                  </div>
                </div>
              ) : (
                <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmarBorrado(true)}>
                  <Trash2 size={16} /> Eliminar insumo
                </Button>
              )}
            </div>
          )}
        </form>
      </Modal>

      {/* Modal detalle de proveedores */}
      <Modal
        open={!!detalleAbierto}
        onClose={cerrarDetalle}
        title={detalleAbierto ? `Proveedores — ${detalleAbierto.nombre}` : undefined}
        maxWidth="lg"
      >
        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {errorProveedor && <p className="text-sm text-error bg-error/10 rounded-lg px-4 py-2">{errorProveedor}</p>}

          {cargandoProveedores ? (
            <div className="flex justify-center py-10"><Spinner size={24} /></div>
          ) : proveedores.length === 0 ? (
            <p className="text-sm text-muted text-center py-6">Este insumo no tiene proveedores asignados.</p>
          ) : (
            detalleAbierto && proveedores.map((p) => (
              <div key={p.id} className="border border-border rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <p className="text-base font-medium text-text-strong truncate">
                      {p.nombre ?? "Proveedor sin nombre"}
                    </p>
                    {p.es_principal && <Badge variant="accent">Principal</Badge>}
                  </div>
                  <p className="text-base font-semibold text-text-strong shrink-0">
                    {formatPrecioInsumo(p.precio_actual_centavos, detalleAbierto.unidad_medida)}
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
                            {formatPrecioInsumo(h.precio, detalleAbierto.unidad_medida)}
                            {anterior && cambio > 0 && <ArrowUp size={12} className="text-error" />}
                            {anterior && cambio < 0 && <ArrowDown size={12} className="text-success" />}
                            {anterior && cambio === 0 && <Minus size={12} className="text-muted" />}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  {!p.es_principal && (
                    <Button variant="secondary" size="sm" onClick={() => hacerPrincipal(p)}>
                      Hacer principal
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" onClick={() => quitarProveedor(p)}>
                    Quitar
                  </Button>
                </div>
              </div>
            ))
          )}

          {detalleAbierto && !cargandoProveedores && (
            formProveedor ? (
              <form onSubmit={guardarProveedor} className="border border-border-hi rounded-xl p-4 space-y-4">
                <div>
                  <p className="text-sm font-medium text-text">Agregar proveedor o actualizar precio</p>
                  <p className="text-xs text-muted mt-0.5">
                    Si el proveedor ya está en la lista, se actualiza su precio y queda en el historial.
                  </p>
                </div>
                <Input
                  label="Proveedor *"
                  type="text"
                  list="catalogo-proveedores"
                  value={formProveedor.nombre}
                  onChange={(e) => setFormProveedor({ ...formProveedor, nombre: e.target.value })}
                  placeholder="Ej. Tostadora del Norte"
                  required
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Select
                    label="Precio por"
                    value={formProveedor.presentacion}
                    onChange={(e) => setFormProveedor({ ...formProveedor, presentacion: e.target.value })}
                  >
                    <option value="comercial">{presentacionComercial(detalleAbierto.unidad_medida).nombre}</option>
                    {detalleAbierto.empaques.map((emp) => (
                      <option key={emp.id} value={emp.id}>{emp.nombre}</option>
                    ))}
                  </Select>
                  <Input
                    label="Te cobra ($) *"
                    type="number"
                    step="any"
                    min="0"
                    value={formProveedor.costo}
                    onChange={(e) => setFormProveedor({ ...formProveedor, costo: e.target.value })}
                    placeholder="Ej. 320"
                    required
                  />
                </div>
                <label className="flex items-center gap-3 text-sm text-text cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-accent"
                    checked={formProveedor.principal}
                    onChange={(e) => setFormProveedor({ ...formProveedor, principal: e.target.checked })}
                  />
                  Usar como proveedor principal (define el costo en recetas)
                </label>
                <div className="flex gap-3">
                  <Button type="button" variant="secondary" size="md" className="flex-1" onClick={() => setFormProveedor(null)}>
                    Cancelar
                  </Button>
                  <Button type="submit" variant="primary" size="md" className="flex-1" disabled={guardandoProveedor}>
                    {guardandoProveedor ? <Spinner size={16} /> : "Guardar"}
                  </Button>
                </div>
              </form>
            ) : (
              <Button
                variant="secondary"
                size="md"
                className="w-full"
                onClick={() => { setErrorProveedor(""); setFormProveedor({ ...FORM_PROVEEDOR_VACIO }); }}
              >
                <Plus size={16} /> Agregar proveedor o actualizar precio
              </Button>
            )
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

      <datalist id="catalogo-proveedores">
        {catalogoProveedores.map((p) => (
          <option key={p.id} value={p.nombre} />
        ))}
      </datalist>
    </div>
  );
}
