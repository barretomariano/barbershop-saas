// Frases cortas y útiles sobre HOY, calculadas con las ventas de la propia barbería (o del barbero). Lógica pura.
import type { Destino } from "./navegacion";
import { formatearARS } from "./dinero";

export interface DiaVentas { dia: string; cantidad: number; vendido: number }
export interface Aviso { id: "dia" | "semana" | "record" | "mes" | "meta"; texto: string; ir: Destino }

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const numeroDia = (f: string) => new Date(`${f}T12:00:00Z`).getUTCDay();
const plural = (d: string) => (d.endsWith("o") ? `${d}s` : d); // sábados, domingos; los lunes, los martes...
const cortes = (n: number) => `${n} ${n === 1 ? "corte" : "cortes"}`;
const pesos = (n: number) => formatearARS(Math.round(n));
const prom = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / (xs.length || 1);

export interface EntradaAvisos {
  hoy: string;                       // AAAA-MM-DD argentino
  serie: DiaVentas[];                // ventas por día, últimos ~70 días (incluye hoy)
  semanaPasadaMismaHora: number;     // cortes del mismo día de la semana pasada hasta esta hora
  meta: number | null;               // meta del mes en pesos
  gestion: boolean;
}

export function armarAvisos({ hoy, serie, semanaPasadaMismaHora: antes, meta, gestion }: EntradaAvisos): Aviso[] {
  const salida: Aviso[] = [];
  const wd = numeroDia(hoy);
  const nombre = DIAS[wd];
  const deHoy = serie.find((d) => d.dia === hoy);
  const n = deHoy?.cantidad ?? 0;
  const previos = serie.filter((d) => d.dia < hoy && d.cantidad > 0); // los días sin ventas se toman como cerrados

  // Cómo suele ser este día de la semana. Con menos de 3 muestras no se afirma nada.
  const iguales = previos.filter((d) => numeroDia(d.dia) === wd);
  if (iguales.length >= 3 && previos.length >= 12) {
    const suyo = prom(iguales.map((d) => d.cantidad));
    const general = prom(previos.map((d) => d.cantidad));
    const tipo = suyo <= general * 0.85 ? "suelen ser más tranquilos" : suyo >= general * 1.15 ? "suelen ser de los días fuertes" : "suelen ser días parejos";
    salida.push({ id: "dia", ir: "reportes", texto: `Hoy es ${nombre}: los ${plural(nombre)} ${tipo} (unos ${cortes(Math.round(suyo))} por día).` });
  }

  if (antes > 0 || n > 0) {
    const dif = n - antes;
    const texto = antes === 0 ? `Hoy ${gestion ? "van" : "hiciste"} ${cortes(n)}. El ${nombre} pasado a esta hora no había ventas.`
      : dif > 0 ? `${gestion ? "Van" : "Hiciste"} ${cortes(dif)} más que el ${nombre} pasado a esta hora.`
      : dif < 0 ? `${gestion ? "Van" : "Hiciste"} ${cortes(-dif)} menos que el ${nombre} pasado a esta hora.`
      : `${gestion ? "Van" : "Hiciste"} los mismos cortes que el ${nombre} pasado a esta hora.`;
    salida.push({ id: "semana", ir: "reportes", texto });
  }

  const record = Math.max(0, ...previos.map((d) => d.vendido));
  if (deHoy && previos.length >= 10 && deHoy.vendido > record) {
    salida.push({ id: "record", ir: "reportes", texto: `Récord: hoy es el día de más ventas de las últimas semanas (${pesos(deHoy.vendido)}).` });
  }

  const mes = hoy.slice(0, 7);
  const delMes = serie.filter((d) => d.dia.startsWith(mes)).reduce((s, d) => s + d.vendido, 0);
  if (meta && meta > 0) {
    salida.push({ id: "meta", ir: "resumen", texto: delMes >= meta ? "Meta del mes cumplida." : `Faltan ${pesos(meta - delMes)} para la meta del mes.` });
  } else {
    const [a, m, d] = hoy.split("-").map(Number);
    const ant = `${m === 1 ? a - 1 : a}-${String(m === 1 ? 12 : m - 1).padStart(2, "0")}`;
    const previo = serie.filter((x) => x.dia.startsWith(ant) && Number(x.dia.slice(8)) <= d).reduce((s, x) => s + x.vendido, 0);
    if (previo > 0 && delMes !== previo) {
      const pct = Math.round((Math.abs(delMes - previo) / previo) * 100);
      if (pct > 0) salida.push({ id: "mes", ir: "resumen", texto: `Este mes va un ${pct}% ${delMes > previo ? "arriba" : "abajo"} del anterior a esta altura.` });
    }
  }
  return salida;
}
