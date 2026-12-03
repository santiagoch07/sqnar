import { describe, expect, it } from "vitest";
import { construirCVU, getCostoEfectivo } from "@/lib/cvu";
import type { Insumo, InsumoProveedor, ProductoInsumo } from "@/lib/types";

const insumo = (id: string, nombre: string): Insumo => ({
  id,
  empresa_id: "empresa-1",
  nombre,
  unidad_medida: "ml",
  cantidad_actual: 1000,
  punto_reorden: 0,
  created_at: "",
  updated_at: "",
});

const linea = (producto_id: string, insumo_id: string, cantidad_requerida: number): ProductoInsumo => ({
  id: `${producto_id}-${insumo_id}`,
  producto_id,
  insumo_id,
  cantidad_requerida,
  created_at: "",
});

const proveedor = (insumo_id: string, precio: number, es_principal = true): InsumoProveedor => ({
  id: `ip-${insumo_id}-${precio}`,
  insumo_id,
  proveedor_id: "prov-1",
  es_principal,
  precio_actual_centavos: precio,
  created_at: "",
});

describe("construirCVU", () => {
  const insumos = [insumo("leche", "Leche"), insumo("cafe", "Café")];

  it("calcula el CVU con el precio vigente del proveedor principal", () => {
    // latte: 250 ml de leche a 2.5 c/ml + 18 g de café a 30 c/g = 625 + 540
    const mapa = construirCVU(
      ["latte"],
      [linea("latte", "leche", 250), linea("latte", "cafe", 18)],
      insumos,
      [proveedor("leche", 2.5), proveedor("cafe", 30)]
    );

    expect(mapa.get("latte")).toEqual({
      tiene_receta: true,
      cvu: 1165,
      completo: true,
      insumos_sin_precio: [],
    });
  });

  it("marca sin receta a los productos que no tienen líneas", () => {
    const mapa = construirCVU(["galleta"], [linea("latte", "leche", 250)], insumos, [proveedor("leche", 2.5)]);

    expect(mapa.get("galleta")).toEqual({
      tiene_receta: false,
      cvu: null,
      completo: false,
      insumos_sin_precio: [],
    });
  });

  it("no entrega CVU si falta proveedor principal en algún insumo", () => {
    const mapa = construirCVU(
      ["latte"],
      [linea("latte", "leche", 250), linea("latte", "cafe", 18)],
      insumos,
      [proveedor("leche", 2.5), proveedor("cafe", 30, false)]
    );

    expect(mapa.get("latte")).toEqual({
      tiene_receta: true,
      cvu: null,
      completo: false,
      insumos_sin_precio: ["Café"],
    });
  });

  it("trata un precio en 0 como sin precio", () => {
    const mapa = construirCVU(["latte"], [linea("latte", "leche", 250)], insumos, [proveedor("leche", 0)]);

    expect(mapa.get("latte")?.cvu).toBeNull();
    expect(mapa.get("latte")?.insumos_sin_precio).toEqual(["Leche"]);
  });
});

describe("getCostoEfectivo", () => {
  it("usa el CVU en vivo cuando la receta está completa", () => {
    const mapa = construirCVU(["latte"], [linea("latte", "leche", 250)], [insumo("leche", "Leche")], [
      proveedor("leche", 2.5),
    ]);

    expect(getCostoEfectivo("latte", 400, mapa)).toEqual({ costo: 625, tiene_receta: true, cvu_completo: true });
  });

  it("cae al costo guardado si la receta está incompleta o no existe", () => {
    const mapa = construirCVU(["latte", "galleta"], [linea("latte", "leche", 250)], [insumo("leche", "Leche")], []);

    expect(getCostoEfectivo("latte", 400, mapa)).toEqual({ costo: 400, tiene_receta: true, cvu_completo: false });
    expect(getCostoEfectivo("galleta", 900, mapa)).toEqual({ costo: 900, tiene_receta: false, cvu_completo: false });
    expect(getCostoEfectivo("desconocido", 100, mapa)).toEqual({ costo: 100, tiene_receta: false, cvu_completo: false });
  });
});
