import type { ModuloNegocio, Rol } from "./tipos";

// La app tiene pestañas fijas abajo: Ventas (principal, diaria), Gastos (solo dueño/encargado), Agenda (si el módulo está
// encendido), Resumen (Panorama y Reportes) y Ajustes. Cobros ya no existe en la interfaz (las tablas siguen en la base).
export type Tab = "ventas" | "gastos" | "agenda" | "resumen" | "ajustes";
export type SubResumen = "panorama" | "reportes";
export type SubAjustes = "marca" | "clientes" | "servicios" | "pagos" | "equipo" | "comisiones" | "horarios" | "modulos" | "metas" | "apariencia" | "historial" | "ayuda";

// Todo lugar al que puede llevar un widget o un botón.
// "inicio" y "cobros" se mantienen como destinos viejos: ahora llevan a Ventas.
export type Destino = "inicio" | "ventas" | "gastos" | "cobros" | "agenda" | SubResumen | "resumen" | "ajustes" | SubAjustes;

export interface Ubicacion { tab: Tab; sub: SubResumen | SubAjustes | null }

const RESUMEN: SubResumen[] = ["panorama", "reportes"];
const AJUSTES: SubAjustes[] = ["marca", "clientes", "servicios", "pagos", "equipo", "comisiones", "horarios", "modulos", "metas", "apariencia", "historial", "ayuda"];

export function subResumenDisponibles(): SubResumen[] {
  return RESUMEN;
}

// Gastos es solo para dueño y encargado.
export function puedeVerGastos(rol: Rol): boolean {
  return rol !== "BARBER";
}

export function subAjustesDisponibles(rol: Rol, modulos: ModuloNegocio[]): SubAjustes[] {
  const hayAgenda = modulos.includes("AGENDA");
  const hayClientes = modulos.includes("CLIENTES");
  return AJUSTES.filter((s) => {
    if (s === "clientes") return hayClientes;
    if (s === "horarios") return hayAgenda && rol !== "BARBER";
    if (s === "apariencia" || s === "ayuda") return true;
    if (s === "servicios") return rol !== "BARBER";
    if (s === "marca" || s === "pagos" || s === "equipo" || s === "comisiones" || s === "modulos" || s === "metas" || s === "historial") return rol === "OWNER";
    return false;
  });
}

// Traduce un destino a pestaña + sección, respetando rol y módulos. Si no corresponde, vuelve a Ventas.
export function ubicar(destino: Destino, rol: Rol, modulos: ModuloNegocio[]): Ubicacion {
  if (destino === "inicio" || destino === "ventas" || destino === "cobros") return { tab: "ventas", sub: null };
  if (destino === "gastos") return puedeVerGastos(rol) ? { tab: "gastos", sub: null } : { tab: "ventas", sub: null };
  if (destino === "agenda") return modulos.includes("AGENDA") ? { tab: "agenda", sub: null } : { tab: "ventas", sub: null };
  if (destino === "resumen") return { tab: "resumen", sub: "panorama" };
  if (destino === "ajustes") return { tab: "ajustes", sub: null };
  if ((RESUMEN as string[]).includes(destino)) return { tab: "resumen", sub: destino as SubResumen };
  if (subAjustesDisponibles(rol, modulos).includes(destino as SubAjustes)) return { tab: "ajustes", sub: destino as SubAjustes };
  return { tab: "ajustes", sub: null };
}

export interface ItemTab { id: Tab; texto: string }

export function pestanasVisibles(modulos: ModuloNegocio[], rol: Rol = "OWNER"): ItemTab[] {
  return [
    { id: "ventas", texto: "Ventas" },
    ...(puedeVerGastos(rol) ? [{ id: "gastos" as Tab, texto: "Gastos" }] : []),
    ...(modulos.includes("AGENDA") ? [{ id: "agenda" as Tab, texto: "Agenda" }] : []),
    { id: "resumen", texto: "Resumen" },
    { id: "ajustes", texto: "Ajustes" },
  ];
}

// El botón flotante de nueva venta existe solo en Ventas.
export function mostrarBotonVenta(tab: Tab): boolean {
  return tab === "ventas";
}

// El botón flotante de nuevo turno existe solo en Agenda.
export function mostrarBotonTurno(tab: Tab): boolean {
  return tab === "agenda";
}
