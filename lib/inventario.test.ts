import { describe, expect, it } from "vitest";
import {
  calcularCostoReceta,
  calcularEstadoProducto,
  convertirCompraAUnidadBase,
} from "@/lib/inventario";
import type { Producto, ProductoInsumo, Insumo, InsumoProveedor } from "@/lib/types";

const insumo = (overrides: Partial<Insumo> = {}): Insumo => ({
  id: "insumo-1",
  empresa_id: "empresa-1",
  nombre: "Café molido",
  unidad_medida: "g",
  cantidad_actual: 1000,
  punto_reorden: 200,
  created_at: "2026-07-01T00:00:00Z",
  updated_at: "2026-07-01T00:00:00Z",
  ...overrides,
});

const lineaReceta = (overrides: Partial<ProductoInsumo> = {}): ProductoInsumo => ({
  id: "receta-1",
  producto_id: "producto-1",
  insumo_id: "insumo-1",
  cantidad_requerida: 20,
  created_at: "2026-07-01T00:00:00Z",
  ...overrides,
});

const insumoProveedor = (overrides: Partial<InsumoProveedor> = {}): InsumoProveedor => ({
  id: "ip-1",
  insumo_id: "insumo-1",
  proveedor_id: "proveedor-1",
  es_principal: true,
  precio_actual_centavos: 50,
  created_at: "2026-07-01T00:00:00Z",
  ...overrides,
});

const producto = (overrides: Partial<Producto> = {}): Producto => ({
  id: "producto-1",
  empresa_id: "empresa-1",
  nombre: "Café americano",
  precio: 4000,
  costo: 1000,
  categoria_id: null,
  categoria_nombre: null,
  disponible: true,
  created_at: "2026-07-01T00:00:00Z",
  ...overrides,
});

describe("calcularCostoReceta", () => {
  it("suma cantidad_requerida × precio del proveedor principal", () => {
    const receta = [lineaReceta({ insumo_id: "insumo-1", cantidad_requerida: 20 })];
    const insumos = [insumo({ id: "insumo-1" })];
    const insumoProveedores = [
      insumoProveedor({ insumo_id: "insumo-1", es_principal: true, precio_actual_centavos: 50 }),
    ];

    expect(calcularCostoReceta(receta, insumos, insumoProveedores)).toEqual({
      costoCentavos: 1000,
      insumosSinPrecio: [],
    });
  });

  it("suma varias líneas de receta", () => {
    const receta = [
      lineaReceta({ insumo_id: "insumo-1", cantidad_requerida: 20 }),
      lineaReceta({ id: "receta-2", insumo_id: "insumo-2", cantidad_requerida: 10 }),
    ];
    const insumos = [insumo({ id: "insumo-1" }), insumo({ id: "insumo-2" })];
    const insumoProveedores = [
      insumoProveedor({ insumo_id: "insumo-1", es_principal: true, precio_actual_centavos: 50 }),
      insumoProveedor({
        id: "ip-2",
        insumo_id: "insumo-2",
        es_principal: true,
        precio_actual_centavos: 30,
      }),
    ];

    // 20*50 + 10*30 = 1000 + 300
    expect(calcularCostoReceta(receta, insumos, insumoProveedores)).toEqual({
      costoCentavos: 1300,
      insumosSinPrecio: [],
    });
  });

  it("aporta 0 y reporta el insumo en insumosSinPrecio si no tiene proveedor principal asignado", () => {
    const receta = [lineaReceta({ insumo_id: "insumo-1", cantidad_requerida: 20 })];
    const insumos = [insumo({ id: "insumo-1", nombre: "Café molido" })];
    // proveedor existe pero no es principal
    const insumoProveedores = [
      insumoProveedor({ insumo_id: "insumo-1", es_principal: false, precio_actual_centavos: 50 }),
    ];

    expect(calcularCostoReceta(receta, insumos, insumoProveedores)).toEqual({
      costoCentavos: 0,
      insumosSinPrecio: ["Café molido"],
    });
  });

  it("regresa costoCentavos 0 e insumosSinPrecio vacío con receta vacía", () => {
    expect(calcularCostoReceta([], [], [])).toEqual({
      costoCentavos: 0,
      insumosSinPrecio: [],
    });
  });
});

describe("calcularEstadoProducto", () => {
  it("regresa 'desactivado' si el producto no está disponible, sin importar el stock", () => {
    const p = producto({ disponible: false });
    const receta = [lineaReceta({ cantidad_requerida: 1 })];
    const insumos = [insumo({ cantidad_actual: 1000 })];

    expect(calcularEstadoProducto(p, receta, insumos)).toBe("desactivado");
  });

  it("regresa 'disponible' cuando no hay receta asociada", () => {
    const p = producto({ disponible: true });
    expect(calcularEstadoProducto(p, [], [])).toBe("disponible");
  });

  it("regresa 'warning' si algún insumo tiene cantidad_actual <= 0", () => {
    const p = producto({ disponible: true });
    const receta = [lineaReceta({ insumo_id: "insumo-1", cantidad_requerida: 20 })];
    const insumos = [insumo({ id: "insumo-1", cantidad_actual: 0 })];

    expect(calcularEstadoProducto(p, receta, insumos)).toBe("warning");
  });

  it("regresa 'warning' si el mínimo de unidades posibles es <= 2", () => {
    const p = producto({ disponible: true });
    const receta = [lineaReceta({ insumo_id: "insumo-1", cantidad_requerida: 20 })];
    // 40 / 20 = 2 unidades posibles
    const insumos = [insumo({ id: "insumo-1", cantidad_actual: 40 })];

    expect(calcularEstadoProducto(p, receta, insumos)).toBe("warning");
  });

  it("regresa 'disponible' si el mínimo de unidades posibles es > 2", () => {
    const p = producto({ disponible: true });
    const receta = [lineaReceta({ insumo_id: "insumo-1", cantidad_requerida: 20 })];
    // 100 / 20 = 5 unidades posibles
    const insumos = [insumo({ id: "insumo-1", cantidad_actual: 100 })];

    expect(calcularEstadoProducto(p, receta, insumos)).toBe("disponible");
  });

  it("usa el mínimo entre varios insumos de la receta", () => {
    const p = producto({ disponible: true });
    const receta = [
      lineaReceta({ insumo_id: "insumo-1", cantidad_requerida: 10 }),
      lineaReceta({ id: "receta-2", insumo_id: "insumo-2", cantidad_requerida: 5 }),
    ];
    const insumos = [
      insumo({ id: "insumo-1", cantidad_actual: 100 }), // 10 unidades posibles
      insumo({ id: "insumo-2", cantidad_actual: 10 }), // 2 unidades posibles -> limita
    ];

    expect(calcularEstadoProducto(p, receta, insumos)).toBe("warning");
  });
});

describe("convertirCompraAUnidadBase", () => {
  it("convierte cantidad comprada a unidad base y calcula el precio unitario", () => {
    // 3 bolsas de 900g por $270.00 (27000 centavos)
    const resultado = convertirCompraAUnidadBase(3, 900, 27000);

    expect(resultado.cantidadEnUnidadBase).toBe(2700);
    expect(resultado.precioUnitarioCentavos).toBe(10);
  });

  it("redondea el precio unitario cuando la división no es exacta", () => {
    const resultado = convertirCompraAUnidadBase(1, 3, 100);

    expect(resultado.cantidadEnUnidadBase).toBe(3);
    expect(resultado.precioUnitarioCentavos).toBe(33); // 100/3 = 33.33 -> 33
  });
});
