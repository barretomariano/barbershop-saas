import { describe, expect, it } from "vitest";
import { ESTADO_INICIAL, pasoAlcanzable, pasosDeVenta, siguientePaso, ventaLista, tocarItem, restarItem, totalItems, type EstadoVenta } from "./venta";

const base = (e: Partial<EstadoVenta> = {}): EstadoVenta => ({ ...ESTADO_INICIAL, ...e });

describe("flujo de nueva venta", () => {
  it("con clientes: servicio → pago → cliente; sin clientes se salta el cliente (la nota ya no es un paso)", () => {
    expect(pasosDeVenta(true, false)).toEqual(["servicio", "pago", "cliente"]);
    expect(pasosDeVenta(false, false)).toEqual(["servicio", "pago"]);
  });

  it("cobrar un turno solo pide el medio de pago", () => {
    expect(pasosDeVenta(true, true)).toEqual(["pago"]);
  });

  it("empieza en servicio y cada elección habilita el siguiente paso", () => {
    const pasos = pasosDeVenta(true, false);
    let e = base();
    expect(siguientePaso(pasos, e)).toBe("servicio");
    e = base({ items: [{ id: "s1", qty: 1 }], monto: "8000" });
    expect(siguientePaso(pasos, e)).toBe("pago");
    e = { ...e, medio: "EFECTIVO" };
    expect(siguientePaso(pasos, e)).toBe("cliente");
    e = { ...e, clienteElegido: true };
    expect(siguientePaso(pasos, e)).toBe("confirmar");
    expect(ventaLista(pasos, e)).toBe(true);
  });

  it("los pasos posteriores están bloqueados hasta completar los anteriores", () => {
    const pasos = pasosDeVenta(true, false);
    const e = base({ items: [{ id: "s1", qty: 1 }], monto: "8000" });
    expect(pasoAlcanzable(pasos, "servicio", e)).toBe(true);
    expect(pasoAlcanzable(pasos, "pago", e)).toBe(true);
    expect(pasoAlcanzable(pasos, "cliente", e)).toBe(false);
  });

  it("'Otro monto' exige un monto válido; un monto con centavos no desbloquea nada", () => {
    const pasos = pasosDeVenta(false, false);
    expect(siguientePaso(pasos, base({ otroMonto: true, monto: "" }))).toBe("servicio");
    expect(siguientePaso(pasos, base({ otroMonto: true, monto: "7500,50" }))).toBe("servicio");
    expect(siguientePaso(pasos, base({ otroMonto: true, monto: "7500" }))).toBe("pago");
  });

  it("si se vuelve atrás y se cambia el servicio, el resto se conserva y vuelve a confirmar", () => {
    const pasos = pasosDeVenta(true, false);
    const completo = base({ items: [{ id: "s1", qty: 1 }], monto: "8000", medio: "DEBITO", clienteElegido: true });
    const cambiado = { ...completo, items: [{ id: "s2", qty: 1 }], monto: "12000" };
    expect(siguientePaso(pasos, cambiado)).toBe("confirmar");
  });

  it("sin servicio ni 'otro monto' la venta no está lista aunque haya monto escrito", () => {
    const pasos = pasosDeVenta(false, false);
    expect(ventaLista(pasos, base({ monto: "5000", medio: "EFECTIVO" }))).toBe(false);
  });
});

describe("ticket con varios ítems", () => {
  const item = (id: string, kind: "SERVICIO" | "PRODUCTO", precio: number) => ({ id, business_id: "n", name: id, default_price: precio, duration_minutes: 30, active: true, kind });
  const corte = item("corte", "SERVICIO", 10000);
  const cera = item("cera", "PRODUCTO", 4000);

  it("los productos suman unidades y los servicios se marcan o desmarcan", () => {
    let items = tocarItem(tocarItem(tocarItem([], corte, true), cera, true), cera, true);
    expect(totalItems(items, [corte, cera])).toBe(18000);
    items = tocarItem(items, corte, true);
    expect(restarItem(items, "cera")).toEqual([{ id: "cera", qty: 1 }]);
    expect(restarItem(restarItem(items, "cera"), "cera")).toEqual([]);
  });

  it("sin venta por ítems se elige uno solo", () => {
    expect(tocarItem([{ id: "corte", qty: 1 }], cera, false)).toEqual([{ id: "cera", qty: 1 }]);
  });

  it("al cobrar un turno se pueden sumar ítems", () => {
    expect(pasosDeVenta(true, true, true)).toEqual(["servicio", "pago"]);
  });
});
