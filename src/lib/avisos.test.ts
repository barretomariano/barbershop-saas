import { describe, expect, it } from "vitest";
import { armarAvisos, type DiaVentas } from "./avisos";
import { sumarDias } from "./turnos";

const HOY = "2026-12-23"; // miércoles
const serie: DiaVentas[] = Array.from({ length: 35 }, (_, i) => {
  const dia = sumarDias(HOY, -(i + 1));
  const miercoles = new Date(`${dia}T12:00:00Z`).getUTCDay() === 3;
  return { dia, cantidad: miercoles ? 4 : 10, vendido: miercoles ? 40000 : 100000 };
});
const base = { hoy: HOY, serie, semanaPasadaMismaHora: 3, meta: null, gestion: false };

describe("avisos", () => {
  it("detecta un día tranquilo y compara con la semana pasada", () => {
    const a = armarAvisos({ ...base, serie: [...serie, { dia: HOY, cantidad: 5, vendido: 50000 }] });
    expect(a.find((x) => x.id === "dia")?.texto).toContain("los miércoles suelen ser más tranquilos");
    expect(a.find((x) => x.id === "semana")?.texto).toBe("Hiciste 2 cortes más que el miércoles pasado a esta hora.");
  });
  it("sin historial no inventa nada", () => {
    expect(armarAvisos({ ...base, serie: [], semanaPasadaMismaHora: 0 })).toEqual([]);
  });
  it("muestra lo que falta para la meta", () => {
    expect(armarAvisos({ ...base, meta: 10_000_000 }).some((x) => x.id === "meta")).toBe(true);
  });
});
