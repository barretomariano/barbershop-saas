import { tipoDe, type MedioPago, type Servicio } from "./tipos";
import { parsearMonto } from "./validacion";

// Pasos del modal de nueva venta. Cada paso se desbloquea cuando el anterior está completo.
// La nota ya no es un paso: es un campo opcional que se abre en la pantalla de confirmación.
export type Paso = "servicio" | "pago" | "cliente" | "confirmar";

export interface ItemElegido { id: string; qty: number }

export interface EstadoVenta {
  items: ItemElegido[];     // lo que se vendió (servicios, adicionales y productos)
  otroMonto: boolean;       // se eligió "Otro monto" en vez de un servicio
  monto: string;
  medio: MedioPago | null;
  clienteElegido: boolean;  // "Sin cliente" también cuenta como elegido
  clienteId: string;
  nota: string;             // opcional, se escribe en la confirmación
}

export const ESTADO_INICIAL: EstadoVenta = {
  items: [], otroMonto: false, monto: "", medio: null, clienteElegido: false, clienteId: "", nota: "",
};

// Al cobrar un turno el servicio ya viene elegido; con venta por ítems se puede sumar un adicional o un producto.
export function pasosDeVenta(hayClientes: boolean, esTurno: boolean, porItems = false): Exclude<Paso, "confirmar">[] {
  if (esTurno) return porItems ? ["servicio", "pago"] : ["pago"];
  return ["servicio", "pago", ...(hayClientes ? (["cliente"] as const) : [])];
}

export function pasoCompleto(p: Exclude<Paso, "confirmar">, e: EstadoVenta): boolean {
  switch (p) {
    case "servicio": return parsearMonto(e.monto) !== null && (e.items.length > 0 || e.otroMonto);
    case "pago": return e.medio !== null;
    case "cliente": return e.clienteElegido;
  }
}

// Un paso se puede abrir solo si todos los anteriores están completos.
export function pasoAlcanzable(pasos: Exclude<Paso, "confirmar">[], p: Exclude<Paso, "confirmar">, e: EstadoVenta): boolean {
  const i = pasos.indexOf(p);
  return i >= 0 && pasos.slice(0, i).every((x) => pasoCompleto(x, e));
}

// A dónde va el modal después de completar un paso: al primer paso pendiente, y si no queda ninguno, a confirmar.
export function siguientePaso(pasos: Exclude<Paso, "confirmar">[], e: EstadoVenta): Paso {
  return pasos.find((p) => !pasoCompleto(p, e)) ?? "confirmar";
}

export function ventaLista(pasos: Exclude<Paso, "confirmar">[], e: EstadoVenta): boolean {
  return pasos.every((p) => pasoCompleto(p, e));
}

// Un toque en un ítem: servicios y adicionales se marcan o desmarcan; los productos suman unidades.
// Sin venta por ítems (base sin actualizar) se elige uno solo.
export function tocarItem(items: ItemElegido[], s: Servicio, porItems: boolean): ItemElegido[] {
  if (!porItems) return [{ id: s.id, qty: 1 }];
  const actual = items.find((i) => i.id === s.id);
  if (!actual) return [...items, { id: s.id, qty: 1 }];
  if (tipoDe(s) === "PRODUCTO") return items.map((i) => (i.id === s.id ? { ...i, qty: Math.min(i.qty + 1, 50) } : i));
  return items.filter((i) => i.id !== s.id);
}

export function restarItem(items: ItemElegido[], id: string): ItemElegido[] {
  return items.flatMap((i) => (i.id !== id ? [i] : i.qty > 1 ? [{ ...i, qty: i.qty - 1 }] : []));
}

export function totalItems(items: ItemElegido[], catalogo: Servicio[]): number {
  return items.reduce((t, i) => t + (catalogo.find((s) => s.id === i.id)?.default_price ?? 0) * i.qty, 0);
}
