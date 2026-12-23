"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { armarAvisos, type Aviso } from "@/lib/avisos";
import { hoyAR, mesActual } from "@/lib/periodos";
import { rangoDia, sumarDias } from "@/lib/turnos";
import type { Destino } from "@/lib/navegacion";
import type { Membresia } from "@/lib/tipos";
import { Icono } from "@/components/ui";

// "Para tener en cuenta": datos de ayuda sobre hoy. Si no hay historial suficiente, no se muestra.
export default function Avisos({ yo, version, irA }: { yo: Membresia; version: number; irA: (d: Destino) => void }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const gestion = yo.role !== "BARBER";

  useEffect(() => {
    let vivo = true;
    const sb = getSupabase();
    const hoy = hoyAR();
    const haceUnaSemana = rangoDia(sumarDias(hoy, -7))!;
    const corte = new Date(Date.now() - 7 * 86_400_000).toISOString();
    void Promise.all([
      sb.rpc("serie_diaria", { p_business: yo.business_id, p_desde: rangoDia(sumarDias(hoy, -70))!.desde, p_hasta: rangoDia(hoy)!.hasta }),
      sb.rpc("resumen_ventas", { p_business: yo.business_id, p_desde: haceUnaSemana.desde, p_hasta: corte }),
      sb.from("sales_goals").select("barber_membership_id,amount").eq("business_id", yo.business_id).eq("month", mesActual(new Date())),
    ]).then(([s, a, m]) => {
      if (!vivo || s.error || a.error) return;
      const metas = (m.data as { barber_membership_id: string | null; amount: number }[] | null) ?? [];
      setAvisos(armarAvisos({
        hoy, gestion,
        serie: ((s.data as { dia: string; cantidad: number; vendido: number }[]) ?? []).map((f) => ({ dia: String(f.dia), cantidad: Number(f.cantidad), vendido: Number(f.vendido) })),
        semanaPasadaMismaHora: ((a.data as { cantidad: number }[]) ?? []).reduce((t, f) => t + Number(f.cantidad), 0),
        meta: metas.find((x) => x.barber_membership_id === (gestion ? null : yo.id))?.amount ?? null,
      }));
    });
    return () => { vivo = false; };
  }, [yo.business_id, yo.id, gestion, version]);

  if (avisos.length === 0) return null;

  return (
    <div className="tarjeta flex flex-col gap-2">
      <p className="titulo-tarjeta">Para tener en cuenta</p>
      <ul className="flex flex-col">
        {avisos.map((a) => (
          <li key={a.id}>
            <button className="flex w-full items-center justify-between gap-3 py-2 text-left text-sm" onClick={() => irA(a.ir)}>
              <span>{a.texto}</span>
              <span aria-hidden="true" className="flex-none"><Icono nombre="siguiente" tam={16} /></span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
