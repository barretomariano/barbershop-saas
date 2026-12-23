// Lógica pura de la pantalla Ventas: resumen por día de un mes (para el calendario) y total de un día.
import { fechaAR } from "./calendario";
import type { FilaResumenVentas, Venta } from "./tipos";

export interface MovDia { cantidad: number; vendido: number; gastado: number }

export interface VentaMin { sold_at: string; amount: number; status: "VALID" | "CANCELED" }
export interface GastoMin { spent_at: string; amount: number; status: "VALID" | "CANCELED" }

// Agrupa por día argentino. Las anuladas no cuentan.
export function movimientosPorDia(ventas: VentaMin[], gastos: GastoMin[]): Map<string, MovDia> {
  const m = new Map<string, MovDia>();
  const dia = (f: string) => { let x = m.get(f); if (!x) { x = { cantidad: 0, vendido: 0, gastado: 0 }; m.set(f, x); } return x; };
  for (const v of ventas) {
    if (v.status !== "VALID") continue;
    const d = dia(fechaAR(v.sold_at));
    d.cantidad += 1;
    d.vendido += v.amount;
  }
  for (const g of gastos) {
    if (g.status !== "VALID") continue;
    dia(fechaAR(g.spent_at)).gastado += g.amount;
  }
  return m;
}

// Monto corto para la casilla del calendario: 850 -> "850", 12.500 -> "12,5k", 1.250.000 -> "1,3M".
export function montoCorto(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(".", ",").replace(",0", "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(".", ",").replace(",0", "")}k`;
  return String(n);
}

// Trae todas las filas de una consulta paginando de a 1000 (el tope por pedido de la base).
export async function traerTodo<T>(pagina: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: unknown }>, maxPaginas = 10): Promise<{ filas: T[]; error: boolean }> {
  const filas: T[] = [];
  for (let i = 0; i < maxPaginas; i++) {
    const r = await pagina(i * 1000, i * 1000 + 999);
    if (r.error) return { filas: [], error: true };
    const lote = (r.data as T[] | null) ?? [];
    filas.push(...lote);
    if (lote.length < 1000) break;
  }
  return { filas, error: false };
}

export interface ParteDia { id: string; nombre: string; cortes: number; cobrado: number; comision: number; propinas: number; ventas: Venta[] }

// Parte del día de cada barbero. Los totales vienen de la base (resumen_ventas); las ventas sueltas son el detalle.
// Incluye a quien ya no está en el equipo si ese día vendió, para que las cuentas cierren.
export function partesDelDia(filas: FilaResumenVentas[], ventas: Venta[], equipo: { id: string; display_name: string }[]): ParteDia[] {
  return Array.from(new Set(filas.map((f) => f.barber_membership_id)))
    .map((id) => {
      const f = filas.filter((x) => x.barber_membership_id === id);
      const suyas = ventas.filter((v) => v.barber_membership_id === id && v.status === "VALID").sort((a, b) => a.sold_at.localeCompare(b.sold_at));
      return {
        id, nombre: equipo.find((m) => m.id === id)?.display_name ?? "Ex integrante",
        cortes: f.reduce((s, x) => s + x.cantidad, 0), cobrado: f.reduce((s, x) => s + x.vendido, 0),
        comision: f.reduce((s, x) => s + x.para_barbero, 0), propinas: suyas.reduce((s, v) => s + (v.tip ?? 0), 0), ventas: suyas,
      };
    })
    .sort((a, b) => b.cobrado - a.cobrado);
}
