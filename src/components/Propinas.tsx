"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { esquema } from "@/lib/esquema";
import { formatearARS } from "@/lib/dinero";
import type { Membresia } from "@/lib/tipos";
import { Cifra } from "@/components/ui";

export interface RangoPropina { etiqueta: string; desde: string; hasta: string }
interface Fila { barber_membership_id: string; total: number }

// Propinas: van aparte de las ventas y son enteras de quien atendió. El barbero ve las suyas; el dueño, las de todos.
export default function Propinas({ negocio, equipo, rangos, version }: { negocio: string; equipo: Membresia[]; rangos: RangoPropina[]; version: number }) {
  const [filas, setFilas] = useState<Fila[][] | null>(null);
  const clave = rangos.map((r) => r.desde + r.hasta).join("|");

  useEffect(() => {
    if (!esquema.propinasYCorrecciones) return;
    let vivo = true;
    void Promise.all(rangos.map((r) => getSupabase().rpc("resumen_propinas", { p_business: negocio, p_desde: r.desde, p_hasta: r.hasta })))
      .then((res) => { if (vivo && res.every((x) => !x.error)) setFilas(res.map((x) => (x.data as Fila[]) ?? [])); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- "clave" resume el contenido de "rangos".
  }, [negocio, clave, version]);

  if (!esquema.propinasYCorrecciones || !filas) return null;
  const suma = (f: Fila[] | undefined) => (f ?? []).reduce((s, x) => s + Number(x.total), 0);
  const ultimo = filas[rangos.length - 1] ?? [];

  return (
    <div className="tarjeta flex flex-col gap-3">
      <p className="titulo-tarjeta">Propinas</p>
      <div className="flex gap-3">
        {rangos.map((r, i) => (
          <div key={r.etiqueta} className="min-w-0 flex-1">
            <p className="texto-suave text-xs">{r.etiqueta}</p>
            <Cifra max={24} texto={formatearARS(suma(filas[i]))} />
          </div>
        ))}
      </div>
      {ultimo.length > 1 && (
        <ul className="flex flex-col gap-1 text-sm">
          {ultimo.map((f) => (
            <li key={f.barber_membership_id} className="flex justify-between gap-3">
              <span className="truncate">{equipo.find((m) => m.id === f.barber_membership_id)?.display_name ?? "—"}</span>
              <span className="monto">{formatearARS(Number(f.total))}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
