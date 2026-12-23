import { describe, expect, it } from "vitest";
import { partesDelDia, montoCorto, movimientosPorDia, traerTodo } from "./ventasDia";

describe("ventas por día", () => {
  it("agrupa por día argentino y no cuenta las anuladas", () => {
    // 02:30 UTC del 5 es todavía el 4 en Argentina (UTC-3)
    const m = movimientosPorDia(
      [
        { sold_at: "2026-12-05T02:30:00Z", amount: 1000, status: "VALID" },
        { sold_at: "2026-12-05T15:00:00Z", amount: 2000, status: "VALID" },
        { sold_at: "2026-12-05T16:00:00Z", amount: 9999, status: "CANCELED" },
      ],
      [
        { spent_at: "2026-12-05T15:00:00Z", amount: 500, status: "VALID" },
        { spent_at: "2026-12-05T15:30:00Z", amount: 700, status: "CANCELED" },
      ],
    );
    expect(m.get("2026-12-04")).toEqual({ cantidad: 1, vendido: 1000, gastado: 0 });
    expect(m.get("2026-12-05")).toEqual({ cantidad: 1, vendido: 2000, gastado: 500 });
  });

  it("acorta los montos", () => {
    expect(montoCorto(850)).toBe("850");
    expect(montoCorto(12500)).toBe("12,5k");
    expect(montoCorto(40000)).toBe("40k");
    expect(montoCorto(1250000)).toBe("1,3M");
  });

  it("pagina de a 1000 hasta que el lote viene incompleto", async () => {
    const pedidos: number[] = [];
    const r = await traerTodo<number>(async (d) => {
      pedidos.push(d);
      const n = d === 0 ? 1000 : 250;
      return { data: Array.from({ length: n }, (_, i) => d + i), error: null };
    });
    expect(r.filas).toHaveLength(1250);
    expect(pedidos).toEqual([0, 1000]);
    expect((await traerTodo(async () => ({ data: null, error: { message: "x" } }))).error).toBe(true);
  });
});

describe("partesDelDia", () => {
  it("suma cortes, comisión y propinas, sin contar anuladas y sin perder a quien ya no está", () => {
    const fila = { barber_membership_id: "x", payment_method: "EFECTIVO" as const, cantidad: 2, vendido: 20000, para_barbero: 10000, para_local: 10000 };
    const venta = (id: string, tip: number, status: "VALID" | "CANCELED") => ({ id, barber_membership_id: "x", service_name: "Corte", amount: 10000, payment_method: "EFECTIVO" as const, sold_at: "2026-12-23T12:00:00Z", commission_model: "PERCENT" as const, commission_bps: 5000, barber_amount: 5000, local_amount: 5000, status, cancel_reason: null, tip });
    const [p] = partesDelDia([fila], [venta("1", 500, "VALID"), venta("2", 0, "VALID"), venta("3", 900, "CANCELED")], []);
    expect(p).toMatchObject({ nombre: "Ex integrante", cortes: 2, cobrado: 20000, comision: 10000, propinas: 500 });
  });
});
