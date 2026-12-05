"use client";

import type { Membresia, ModuloNegocio } from "@/lib/tipos";
import { subResumenDisponibles, type Destino, type SubResumen } from "@/lib/navegacion";
import { Segmentado } from "@/components/ui";
import Panorama from "@/components/Panorama";
import Reportes from "@/components/Reportes";

const TEXTO: Record<SubResumen, string> = { panorama: "Panorama", reportes: "Reportes" };

// Resumen: la mirada de largo plazo (panorama bruto/neto por período y reportes). Lo del día vive en Ventas y Gastos.
export default function ResumenHub({ yo, equipo, modulos, hayClientes, sub, onSub, irA }: {
  yo: Membresia; equipo: Membresia[]; modulos: ModuloNegocio[]; hayClientes: boolean; sub: SubResumen; onSub: (s: SubResumen) => void; irA: (d: Destino) => void;
}) {
  const disponibles = subResumenDisponibles();
  const actual = disponibles.includes(sub) ? sub : "panorama";
  return (
    <div className="flex flex-col gap-4">
      <Segmentado etiqueta="Secciones del resumen" valor={actual} onCambio={onSub} opciones={disponibles.map((s) => ({ valor: s, texto: TEXTO[s] }))} />
      {actual === "panorama" && <Panorama yo={yo} equipo={equipo} modulos={modulos} irA={irA} />}
      {actual === "reportes" && <Reportes yo={yo} hayClientes={hayClientes} />}
    </div>
  );
}
