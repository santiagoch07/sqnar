"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { Plus, ShoppingCart } from "lucide-react";
import { formatMXN, formatPrecioInsumo, formatFechaEspanol } from "@/lib/format";
import { convertirCompraAUnidadBase, presentacionComercial } from "@/lib/inventario";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Spinner from "@/components/ui/Spinner";

type Empaque = { id: string; nombre: string; factor_conversion: number };

type Insumo = {
  id: string;
  nombre: string;
  unidad_medida: string;
  proveedor_principal: { id: string | null; nombre: string | null; precio_actual_centavos: number } | null;
  empaques: Empaque[];
};

type Proveedor = { id: string; nombre: string };

type Compra = {
  id: string;
  insumo_id: string;
  proveedor_id: string;
  empaque_nombre: string | null;
  cantidad_empaques: number;
  factor_conversion: number;
  cantidad_base: number;
  costo_total_centavos: number;
  precio_unitario_centavos: number;
  fecha: string;
  notas: string | null;
  insumo: { nombre: string; unidad_medida: string } | null;
  proveedor: { nombre: string } | null;
};

const numero = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 });

/** Fecha de hoy en hora local como YYYY-MM-DD (toISOString daría la fecha UTC). */
function hoyLocal(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

async function leerError(res: Response, porDefecto: string): Promise<string> {
  const data = await res.json().catch(() => null);
  return data?.error ?? porDefecto;
}

function descripcionCantidad(c: Compra): string {
  const unidad = c.insumo?.unidad_medida ?? "";
  const base = `${numero.format(c.cantidad_base)} ${unidad}`;
  if (!c.empaque_nombre) return base;
  return `${numero.format(c.cantidad_empaques)} × ${c.empaque_nombre} (${base})`;
}

const PRESENTACION_COMERCIAL = "comercial";
const PRESENTACION_OTRA = "otra";
const PROVEEDOR_NUEVO = "nuevo";

type FormCompra = {
  insumoId: string;
  presentacion: string;   // id de empaque, "comercial" u "otra"
  otraNombre: string;
  otraContenido: string;
  cantidad: string;
  costoTotal: string;
  proveedorId: string;    // id de proveedor o "nuevo"
  proveedorNombre: string;
  fecha: string;
  notas: string;
};

function formVacio(): FormCompra {
  return {
    insumoId: "",
    presentacion: PRESENTACION_COMERCIAL,
    otraNombre: "",
    otraContenido: "",
    cantidad: "1",
    costoTotal: "",
    proveedorId: "",
    proveedorNombre: "",
    fecha: hoyLocal(),
    notas: "",
  };
}

export default function ComprasPage() {
  const [compras, setCompras] = useState<Compra[]>([]);
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorCarga, setErrorCarga] = useState("");

  const [modalAbierto, setModalAbierto] = useState(false);
  const [form, setForm] = useState<FormCompra>(formVacio);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState("");

  const fetchData = useCallback(async () => {
    const [resCompras, resInsumos, resProveedores] = await Promise.all([
      fetch("/api/compras", { cache: "no-store" }),
      fetch("/api/insumos", { cache: "no-store" }),
      fetch("/api/proveedores", { cache: "no-store" }),
    ]);

    if (!resCompras.ok) {
      setErrorCarga(await leerError(resCompras, "No se pudieron cargar las compras"));
    } else {
      setErrorCarga("");
      setCompras(await resCompras.json());
    }
    if (resInsumos.ok) setInsumos(await resInsumos.json());
    if (resProveedores.ok) setProveedores(await resProveedores.json());
    setLoading(false);
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const insumoSel = useMemo(
    () => insumos.find((i) => i.id === form.insumoId) ?? null,
    [insumos, form.insumoId]
  );

  function abrirModal() {
    setForm(formVacio());
    setErrorForm("");
    setModalAbierto(true);
  }

  function elegirInsumo(insumoId: string) {
    const insumo = insumos.find((i) => i.id === insumoId);
    setForm((f) => ({
      ...f,
      insumoId,
      // Presentación por defecto: la primera guardada del insumo, o la comercial.
      presentacion: insumo?.empaques[0]?.id ?? PRESENTACION_COMERCIAL,
      otraNombre: "",
      otraContenido: "",
      // Proveedor por defecto: el principal del insumo.
      proveedorId: insumo?.proveedor_principal?.id ?? f.proveedorId,
    }));
  }

  /** Nombre y contenido (en unidad base) de la presentación elegida; null si falta algo. */
  function resolverPresentacion(): { nombre: string | null; factor: number } | null {
    if (!insumoSel) return null;
    if (form.presentacion === PRESENTACION_COMERCIAL) {
      const comercial = presentacionComercial(insumoSel.unidad_medida);
      return { nombre: comercial.nombre, factor: comercial.factor };
    }
    if (form.presentacion === PRESENTACION_OTRA) {
      const contenido = parseFloat(form.otraContenido);
      if (Number.isNaN(contenido) || contenido <= 0) return null;
      return { nombre: form.otraNombre.trim() || null, factor: contenido };
    }
    const empaque = insumoSel.empaques.find((e) => e.id === form.presentacion);
    return empaque ? { nombre: empaque.nombre, factor: empaque.factor_conversion } : null;
  }

  const presentacion = resolverPresentacion();
  const cantidadNum = parseFloat(form.cantidad);
  const costoNum = parseFloat(form.costoTotal);

  const vistaPrevia =
    insumoSel && presentacion && cantidadNum > 0 && costoNum > 0
      ? convertirCompraAUnidadBase(cantidadNum, presentacion.factor, Math.round(costoNum * 100))
      : null;

  const precioAnterior =
    insumoSel?.proveedor_principal && insumoSel.proveedor_principal.id === form.proveedorId
      ? insumoSel.proveedor_principal.precio_actual_centavos
      : null;

  const cambioPct =
    vistaPrevia && precioAnterior && precioAnterior > 0
      ? ((vistaPrevia.precioUnitarioCentavos - precioAnterior) / precioAnterior) * 100
      : null;

  async function guardarCompra(e: React.FormEvent) {
    e.preventDefault();

    if (!insumoSel) { setErrorForm("Elige un insumo"); return; }
    if (!presentacion) { setErrorForm("Captura el contenido de la presentación"); return; }
    if (Number.isNaN(cantidadNum) || cantidadNum <= 0) { setErrorForm("La cantidad debe ser mayor a 0"); return; }
    if (Number.isNaN(costoNum) || costoNum <= 0) { setErrorForm("Captura cuánto pagaste en total"); return; }

    const esNuevo = form.proveedorId === PROVEEDOR_NUEVO;
    if (!form.proveedorId) { setErrorForm("Elige un proveedor"); return; }
    if (esNuevo && !form.proveedorNombre.trim()) { setErrorForm("Escribe el nombre del proveedor"); return; }

    setGuardando(true);
    setErrorForm("");

    const res = await fetch("/api/compras", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        insumo_id: insumoSel.id,
        proveedor_id: esNuevo ? null : form.proveedorId,
        nombre_proveedor: esNuevo ? form.proveedorNombre.trim() : undefined,
        empaque_nombre: presentacion.nombre,
        cantidad_empaques: cantidadNum,
        factor_conversion: presentacion.factor,
        costo_total_pesos: costoNum,
        fecha: form.fecha || undefined,
        notas: form.notas.trim() || null,
      }),
    });

    setGuardando(false);

    if (!res.ok) {
      setErrorForm(await leerError(res, "Error al registrar la compra"));
      return;
    }

    setModalAbierto(false);
    await fetchData();
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted">
          {loading ? " " : `${compras.length} compras registradas`}
        </p>
        <Button variant="primary" size="md" onClick={abrirModal} disabled={loading || insumos.length === 0}>
          <Plus size={18} /> Registrar compra
        </Button>
      </div>

      {errorCarga && (
        <p className="text-sm text-error bg-error/10 rounded-lg px-4 py-2">{errorCarga}</p>
      )}

      {loading && (
        <div className="flex justify-center py-20"><Spinner size={28} /></div>
      )}

      {!loading && !errorCarga && compras.length === 0 && (
        <div className="flex flex-col items-center gap-4 py-20 text-center">
          <ShoppingCart size={48} className="text-muted" />
          <p className="text-lg text-muted">
            {insumos.length === 0
              ? "Primero registra tus insumos en la pestaña Insumos"
              : "Aún no hay compras registradas"}
          </p>
          <p className="text-sm text-muted max-w-md">
            Cada compra suma al stock y actualiza el precio del proveedor, que es de donde sale el costo de tus recetas.
          </p>
        </div>
      )}

      {!loading && compras.length > 0 && (
        <div className="bg-surface border border-border rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted uppercase tracking-wider border-b border-border">
                <th className="px-5 py-3 font-medium">Fecha</th>
                <th className="px-5 py-3 font-medium">Insumo</th>
                <th className="px-5 py-3 font-medium">Cantidad</th>
                <th className="px-5 py-3 font-medium">Proveedor</th>
                <th className="px-5 py-3 font-medium text-right">Precio</th>
                <th className="px-5 py-3 font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {compras.map((c) => (
                <tr key={c.id} className="border-b border-border last:border-b-0">
                  <td className="px-5 py-4 text-muted whitespace-nowrap">{formatFechaEspanol(c.fecha)}</td>
                  <td className="px-5 py-4 text-text-strong font-medium">
                    {c.insumo?.nombre ?? "—"}
                    {c.notas && <p className="text-xs text-muted font-normal mt-0.5">{c.notas}</p>}
                  </td>
                  <td className="px-5 py-4 text-text">{descripcionCantidad(c)}</td>
                  <td className="px-5 py-4 text-text">{c.proveedor?.nombre ?? "—"}</td>
                  <td className="px-5 py-4 text-text text-right whitespace-nowrap">
                    {formatPrecioInsumo(c.precio_unitario_centavos, c.insumo?.unidad_medida ?? "")}
                  </td>
                  <td className="px-5 py-4 text-text-strong font-semibold text-right whitespace-nowrap">
                    {formatMXN(c.costo_total_centavos)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal registrar compra */}
      <Modal
        open={modalAbierto}
        onClose={() => !guardando && setModalAbierto(false)}
        title="Registrar compra"
        maxWidth="lg"
      >
        <form onSubmit={guardarCompra} className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          {errorForm && <p className="text-sm text-error bg-error/10 rounded-lg px-4 py-2">{errorForm}</p>}

          <Select label="Insumo *" value={form.insumoId} onChange={(e) => elegirInsumo(e.target.value)} required>
            <option value="">Selecciona un insumo…</option>
            {insumos.map((i) => (
              <option key={i.id} value={i.id}>{i.nombre}</option>
            ))}
          </Select>

          {insumoSel && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select
                  label="Presentación *"
                  value={form.presentacion}
                  onChange={(e) => setForm((f) => ({ ...f, presentacion: e.target.value }))}
                >
                  {insumoSel.empaques.map((emp) => (
                    <option key={emp.id} value={emp.id}>{emp.nombre}</option>
                  ))}
                  <option value={PRESENTACION_COMERCIAL}>{presentacionComercial(insumoSel.unidad_medida).nombre}</option>
                  <option value={PRESENTACION_OTRA}>Otra…</option>
                </Select>
                <Input
                  label="¿Cuántas compraste? *"
                  type="number"
                  step="any"
                  min="0"
                  value={form.cantidad}
                  onChange={(e) => setForm((f) => ({ ...f, cantidad: e.target.value }))}
                  required
                />
              </div>

              {form.presentacion === PRESENTACION_OTRA && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Nombre de la presentación"
                    type="text"
                    value={form.otraNombre}
                    onChange={(e) => setForm((f) => ({ ...f, otraNombre: e.target.value }))}
                    placeholder="Ej. Costal 5 kg"
                  />
                  <Input
                    label={`Contenido de cada una (${insumoSel.unidad_medida}) *`}
                    type="number"
                    step="any"
                    min="0"
                    value={form.otraContenido}
                    onChange={(e) => setForm((f) => ({ ...f, otraContenido: e.target.value }))}
                    placeholder="Ej. 5000"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Total pagado ($) *"
                  type="number"
                  step="any"
                  min="0"
                  value={form.costoTotal}
                  onChange={(e) => setForm((f) => ({ ...f, costoTotal: e.target.value }))}
                  placeholder="Ej. 960"
                  required
                />
                <Input
                  label="Fecha *"
                  type="date"
                  max={hoyLocal()}
                  value={form.fecha}
                  onChange={(e) => setForm((f) => ({ ...f, fecha: e.target.value }))}
                  required
                />
              </div>

              <Select
                label="Proveedor *"
                value={form.proveedorId}
                onChange={(e) => setForm((f) => ({ ...f, proveedorId: e.target.value }))}
                required
              >
                <option value="">Selecciona un proveedor…</option>
                {proveedores.map((p) => (
                  <option key={p.id} value={p.id}>{p.nombre}</option>
                ))}
                <option value={PROVEEDOR_NUEVO}>Nuevo proveedor…</option>
              </Select>

              {form.proveedorId === PROVEEDOR_NUEVO && (
                <Input
                  label="Nombre del proveedor *"
                  type="text"
                  value={form.proveedorNombre}
                  onChange={(e) => setForm((f) => ({ ...f, proveedorNombre: e.target.value }))}
                  placeholder="Ej. Tostadora del Norte"
                />
              )}

              <Input
                label="Notas"
                type="text"
                value={form.notas}
                onChange={(e) => setForm((f) => ({ ...f, notas: e.target.value }))}
                placeholder="Ej. Factura A-1023"
              />

              {vistaPrevia && (
                <div className="bg-surface-2 rounded-lg px-4 py-3 space-y-1">
                  <p className="text-sm text-text">
                    Entran al inventario{" "}
                    <span className="font-semibold text-text-strong">
                      {numero.format(vistaPrevia.cantidadEnUnidadBase)} {insumoSel.unidad_medida}
                    </span>{" "}
                    a{" "}
                    <span className="font-semibold text-text-strong">
                      {formatPrecioInsumo(vistaPrevia.precioUnitarioCentavos, insumoSel.unidad_medida)}
                    </span>
                  </p>
                  {cambioPct !== null && Math.abs(cambioPct) >= 0.5 && (
                    <p className={`text-xs ${cambioPct > 0 ? "text-error" : "text-success"}`}>
                      {cambioPct > 0 ? "Subió" : "Bajó"} {Math.abs(cambioPct).toFixed(1)}% contra el precio anterior de este proveedor
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          <div className="flex gap-3 pt-2">
            <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={() => setModalAbierto(false)} disabled={guardando}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="lg" className="flex-1" disabled={guardando || !insumoSel}>
              {guardando ? <Spinner size={16} /> : "Registrar compra"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
