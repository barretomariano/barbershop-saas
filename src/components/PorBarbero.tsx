"use client";

import { useState } from "react";
import { formatearARS } from "@/lib/dinero";
import { horaCorta } from "@/lib/turnos";
import type { ParteDia } from "@/lib/ventasDia";
import { Cifra, Icono } from "@/components/ui";

// Lo que se lleva cada barbero en el día. Se calcula solo: no es un cierre de caja ni hay nada que confirmar.
export default function PorBarbero({ partes, gestion }: { partes: ParteDia[]; gestion: boolean }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  return (
    <div id="por-barbero" className="ancla flex flex-col gap-2">
      <div className="px-2">
        <p className="titulo-tarjeta">{gestion ? "Lo que se lleva cada uno" : "Lo que te llevás"}</p>
        <p className="texto-suave text-xs">Se actualiza solo con cada venta. No hace falta cerrar nada.</p>
      </div>
      {partes.length === 0 && <p className="texto-suave px-2 text-sm">Todavía no hay cortes este día.</p>}
      {partes.map((p) => {
        const ver = !gestion || abierto === p.id;
        return (
          <div key={p.id} className="tarjeta flex flex-col gap-3">
            <button className="flex w-full items-center justify-between gap-3 text-left" aria-expanded={ver} disabled={!gestion} onClick={() => setAbierto(ver ? null : p.id)}>
              <span className="min-w-0">
                <span className="block truncate text-lg font-semibold">{p.nombre}</span>
                <span className="texto-suave block text-xs">{p.cortes} {p.cortes === 1 ? "corte" : "cortes"}{gestion ? (ver ? " · ocultar detalle" : " · ver cada uno") : ""}</span>
              </span>
              {gestion && <span aria-hidden="true" style={{ transform: ver ? "rotate(90deg)" : undefined }}><Icono nombre="siguiente" tam={18} /></span>}
            </button>
            {ver && (
              <ul className="flex flex-col gap-1.5 text-sm">
                {p.ventas.map((v) => (
                  <li key={v.id} className="flex justify-between gap-3">
                    <span className="texto-suave min-w-0 truncate">{horaCorta(v.sold_at)} · {v.service_name ?? "Sin servicio"}{v.tip ? ` · propina ${formatearARS(v.tip)}` : ""}</span>
                    <span className="monto">{formatearARS(v.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
            <dl className="flex flex-col gap-1 border-t pt-2 text-sm">
              <div className="flex justify-between gap-3"><dt className="texto-suave">Cobrado en cortes</dt><dd className="monto">{formatearARS(p.cobrado)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="texto-suave">{gestion ? "Su comisión" : "Tu comisión"}</dt><dd className="monto">{formatearARS(p.comision)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="texto-suave">Propinas</dt><dd className="monto">{formatearARS(p.propinas)}</dd></div>
            </dl>
            {p.ventas.length > 0 && p.ventas.every((v) => v.commission_model === "SALARY") && <p className="texto-suave text-xs">Cobra sueldo fijo: los cortes no suman comisión.</p>}
            <div className="flex items-end justify-between gap-3">
              <span className="font-semibold">{gestion ? "Se lleva" : "Te llevás"}</span>
              <span className="min-w-0 flex-1 text-right"><Cifra max={30} texto={formatearARS(p.comision + p.propinas)} /></span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
