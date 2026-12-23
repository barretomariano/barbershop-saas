"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { esquema } from "@/lib/esquema";
import { formatearARS } from "@/lib/dinero";
import type { Membresia } from "@/lib/tipos";
import { Cifra, Hoja, EncabezadoHoja } from "@/components/ui";

export interface RangoPropina { etiqueta: string; desde: string; hasta: string }
interface Fila { barber_membership_id: string; total: number }

// Propinas: van aparte de las ventas y son enteras de quien atendió. El barbero ve las suyas; el dueño, las de todos.
export default function Propinas({ negocio, equipo, rangos, version }: { negocio: string; equipo: Membresia[]; rangos: RangoPropina[]; version: number }) {
  const [filas, setFilas] = useState<Fila[][] | null>(null);
  const [detalle, setDetalle] = useState(false);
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
  const nombre = (id: string) => equipo.find((m) => m.id === id)?.display_name ?? "Ex integrante";

  return (
    <>
      <button type="button" className="tarjeta tarjeta-click flex w-full flex-col gap-3 text-left" onClick={() => setDetalle(true)} aria-label="Ver detalle de propinas">
        <span className="titulo-tarjeta">Propinas</span>
        <span className="flex w-full gap-3">
          {rangos.map((r, i) => (
            <span key={r.etiqueta} className="block min-w-0 flex-1">
              <span className="texto-suave block text-xs">{r.etiqueta}</span>
              <Cifra max={24} texto={formatearARS(suma(filas[i]))} />
            </span>
          ))}
        </span>
      </button>
      {detalle && (
        <Hoja titulo="Propinas" onCerrar={() => setDetalle(false)}>
          <EncabezadoHoja titulo="Propinas" detalle="Van aparte de las ventas y son enteras de quien atendió." onCerrar={() => setDetalle(false)} />
          <div className="flex flex-col gap-4">
            {rangos.map((r, i) => (
              <div key={r.etiqueta} className="flex flex-col gap-1">
                <p className="flex justify-between font-semibold"><span>{r.etiqueta}</span><span className="monto">{formatearARS(suma(filas[i]))}</span></p>
                {(filas[i] ?? []).map((f) => (
                  <p key={f.barber_membership_id} className="texto-suave flex justify-between text-sm"><span>{nombre(f.barber_membership_id)}</span><span className="monto">{formatearARS(Number(f.total))}</span></p>
                ))}
              </div>
            ))}
          </div>
        </Hoja>
      )}
    </>
  );
}
