import { describe, expect, it } from "vitest";
import { mostrarBotonTurno, mostrarBotonVenta, pestanasVisibles, subAjustesDisponibles, subResumenDisponibles, ubicar } from "./navegacion";

describe("navegación", () => {
  it("las pestañas son Ventas, Gastos, Agenda (solo con el módulo), Resumen y Ajustes", () => {
    expect(pestanasVisibles([]).map((p) => p.id)).toEqual(["ventas", "gastos", "resumen", "ajustes"]);
    expect(pestanasVisibles(["AGENDA"]).map((p) => p.id)).toEqual(["ventas", "gastos", "agenda", "resumen", "ajustes"]);
    expect(pestanasVisibles(["CLIENTES"]).map((p) => p.id)).not.toContain("agenda");
  });

  it("el barbero no ve la pestaña Gastos", () => {
    expect(pestanasVisibles(["AGENDA"], "BARBER").map((p) => p.id)).toEqual(["ventas", "agenda", "resumen", "ajustes"]);
    expect(pestanasVisibles([], "MANAGER").map((p) => p.id)).toContain("gastos");
  });

  it("el botón flotante de venta solo existe en Ventas", () => {
    expect(mostrarBotonVenta("ventas")).toBe(true);
    for (const t of ["gastos", "agenda", "resumen", "ajustes"] as const) expect(mostrarBotonVenta(t)).toBe(false);
    // El botón de turno es al revés: solo en Agenda.
    expect(mostrarBotonTurno("agenda")).toBe(true);
    for (const t of ["ventas", "gastos", "resumen", "ajustes"] as const) expect(mostrarBotonTurno(t)).toBe(false);
  });

  it("Ventas y Gastos son pestañas; Panorama y Reportes viven en Resumen; Clientes en Ajustes", () => {
    expect(ubicar("ventas", "OWNER", [])).toEqual({ tab: "ventas", sub: null });
    expect(ubicar("gastos", "MANAGER", [])).toEqual({ tab: "gastos", sub: null });
    expect(ubicar("panorama", "OWNER", [])).toEqual({ tab: "resumen", sub: "panorama" });
    expect(ubicar("reportes", "BARBER", [])).toEqual({ tab: "resumen", sub: "reportes" });
    expect(ubicar("clientes", "OWNER", ["CLIENTES"])).toEqual({ tab: "ajustes", sub: "clientes" });
  });

  it("Cobros ya no existe en la interfaz: los destinos viejos llevan a Ventas", () => {
    expect(ubicar("cobros", "OWNER", [])).toEqual({ tab: "ventas", sub: null });
    expect(ubicar("inicio", "BARBER", [])).toEqual({ tab: "ventas", sub: null });
    expect(subResumenDisponibles()).toEqual(["panorama", "reportes"]);
  });

  it("un barbero que intenta ir a Gastos cae en Ventas", () => {
    expect(ubicar("gastos", "BARBER", [])).toEqual({ tab: "ventas", sub: null });
  });

  it("si el módulo está apagado, el destino vuelve a Ventas o a Ajustes", () => {
    expect(ubicar("agenda", "OWNER", [])).toEqual({ tab: "ventas", sub: null });
    expect(ubicar("clientes", "OWNER", [])).toEqual({ tab: "ajustes", sub: null });
    expect(ubicar("metas", "BARBER", [])).toEqual({ tab: "ajustes", sub: null });
  });

  it("qué ve cada rol en Ajustes", () => {
    expect(subAjustesDisponibles("BARBER", ["CLIENTES", "AGENDA"])).toEqual(["clientes", "apariencia", "ayuda"]);
    expect(subAjustesDisponibles("MANAGER", [])).toEqual(["servicios", "apariencia", "ayuda"]);
    const dueno = subAjustesDisponibles("OWNER", ["AGENDA", "CLIENTES"]);
    for (const s of ["clientes", "servicios", "equipo", "comisiones", "horarios", "modulos", "metas", "apariencia", "historial", "ayuda"] as const) expect(dueno).toContain(s);
    expect(subAjustesDisponibles("OWNER", [])).not.toContain("horarios");
  });
});
