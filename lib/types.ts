/**
 * Tipos canónicos del modelo de datos.
 * Todas las tablas de negocio incluyen empresa_id (multi-tenant).
 * Excepción: tipos_gasto es catálogo global sin empresa_id.
 */

// ── Infraestructura multi-tenant ────────────────────────────

export type Empresa = {
  id: string;
  nombre: string;
  slug: string;
  created_at: string;
  updated_at: string;
};

export type Rol = "dueno" | "cajero";

export type Usuario = {
  id: string;           // mismo que auth.users.id de Supabase Auth
  empresa_id: string;
  email: string;
  nombre: string | null;
  rol: Rol;
  created_at?: string;
};

// ── Catálogo de productos ────────────────────────────────────

export type Categoria = {
  id: string;
  empresa_id: string;
  nombre: string;
  created_at: string;
};

export type Producto = {
  id: string;
  empresa_id: string;
  nombre: string;
  precio: number;                   // centavos MXN
  costo: number;                    // centavos MXN
  categoria_id: string | null;
  categoria_nombre: string | null;  // campo virtual — join aplanado desde categorias
  disponible: boolean;
  created_at: string;
};

// ── Catálogo global (sin empresa_id) ────────────────────────

export type TipoGasto = {
  id: string;
  nombre: string;
  orden: number;
  created_at: string;
};

// ── Operaciones de caja ──────────────────────────────────────

export type Turno = {
  id: string;
  empresa_id: string;
  fecha_apertura: string;
  fecha_cierre: string | null;
  efectivo_inicial: number;         // centavos MXN
  efectivo_final_sistema: number | null;
  efectivo_final_real: number | null;
  diferencia: number | null;
  notas: string | null;
  estado: "abierto" | "cerrado";
};

export type Orden = {
  id: string;
  empresa_id: string;
  fecha: string;
  total: number;                    // centavos MXN (subtotal + propina)
  propina: number;                  // centavos MXN
  metodo_pago: "efectivo" | "tarjeta";
  turno_id: string | null;
};

export type OrdenItem = {
  id: string;
  empresa_id: string;
  orden_id: string;
  producto_id: string;
  cantidad: number;
  precio_unitario: number;          // centavos MXN al momento de la venta
};

// ── Finanzas ─────────────────────────────────────────────────

export type ProductoRanking = {
  producto_id: string;
  nombre: string;
  categoria_nombre: string | null;
  precio: number;                    // centavos MXN
  costo: number;                     // centavos MXN
  margen_unitario: number;           // precio - costo, centavos
  margen_porcentaje: number;         // (margen / precio) * 100, 1 decimal
  unidades_vendidas: number;
  ingreso_total: number;             // unidades * precio, centavos
  ganancia_total: number;            // unidades * margen_unitario, centavos
  participacion_ganancia: number;    // % sobre total_ganancia de todos los productos
  costo_no_capturado?: boolean;      // true si costo era null o 0
  tiene_receta?: boolean;
  cvu_completo?: boolean;
};

export type Gasto = {
  id: string;
  empresa_id: string;
  mes: number;                      // 1-12
  año: number;                      // >= 2024
  tipo_gasto_id: string;
  monto: number;                    // centavos MXN
  notas: string | null;
  created_at: string;
  updated_at: string;
  tipo?: TipoGasto;                 // embed opcional via .select('*, tipo:tipos_gasto(...)')
};

// ── Inventario ───────────────────────────────────────────────
// empresa_id directo en Insumo y Proveedor. Las tablas hijas
// (empaques, insumo_proveedores, historial_precios, producto_insumos,
// movimientos_inventario) heredan el aislamiento vía join a
// insumos/productos — siempre filtrar por empresa desde el backend.

export type Insumo = {
  id: string;
  empresa_id: string;
  nombre: string;
  unidad_medida: string;
  cantidad_actual: number;          // puede ser negativa (modelo de estimado)
  punto_reorden: number;
  created_at: string;
  updated_at: string;
};

export type EmpaqueInsumo = {
  id: string;
  insumo_id: string;
  nombre: string;                   // ej. "Bolsa 900g"
  factor_conversion: number;        // a la unidad base del insumo
  created_at: string;
};

export type Proveedor = {
  id: string;
  empresa_id: string;
  nombre: string;
  contacto: string | null;
  notas: string | null;
  created_at: string;
  updated_at: string;
};

export type InsumoProveedor = {
  id: string;
  insumo_id: string;
  proveedor_id: string;
  es_principal: boolean;            // solo uno true por insumo_id
  precio_actual_centavos: number;   // centavos por unidad base, con hasta 6 decimales
  created_at: string;
};

export type HistorialPrecio = {
  id: string;
  insumo_id: string;
  proveedor_id: string;
  precio: number;                   // centavos por unidad base, con hasta 6 decimales
  fecha: string;
  created_at: string;
};

export type ProductoInsumo = {
  id: string;
  producto_id: string;
  insumo_id: string;
  cantidad_requerida: number;       // receta / BOM
  created_at: string;
};

export type TipoMovimientoInventario = "venta" | "compra" | "ajuste_manual" | "merma";

export type MovimientoInventario = {
  id: string;
  insumo_id: string;
  tipo: TipoMovimientoInventario;
  cantidad: number;                 // signo depende del tipo
  fecha: string;
  referencia: string | null;        // ej. orden_id como texto si tipo = "venta"
  usuario_id: string | null;
  created_at: string;
};

export type CompraInsumo = {
  id: string;
  empresa_id: string;
  insumo_id: string;
  proveedor_id: string;
  empaque_nombre: string | null;    // null = capturada directo en unidad base
  cantidad_empaques: number;
  factor_conversion: number;
  cantidad_base: number;            // lo que entró al inventario
  costo_total_centavos: number;
  precio_unitario_centavos: number; // centavos por unidad base, 6 decimales
  fecha: string;                    // YYYY-MM-DD
  notas: string | null;
  usuario_id: string | null;
  created_at: string;
};
