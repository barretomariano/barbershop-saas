"use client";

import { useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { porcentajeABps } from "@/lib/validacion";
import { MEDIOS_PAGO, type MedioPago, type Membresia } from "@/lib/tipos";
import { Campo, Icono } from "@/components/ui";

interface Props { yo: Membresia; medios: MedioPago[]; comisionBps: number; disponible: boolean; onCambio: () => void }

// Solo el dueño: qué medios de pago se ofrecen al cobrar y cuánto gana quien vende un producto.
export default function Cobro({ yo, medios, comisionBps, disponible, onCambio }: Props) {
  const [elegidos, setElegidos] = useState<MedioPago[]>(medios);
  const [pct, setPct] = useState(String(comisionBps / 100).replace(".", ","));
  const [msg, setMsg] = useState<{ error: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  if (!disponible) return <p className="texto-suave text-sm">Falta actualizar la base de datos (migración 17) para usar esta sección.</p>;

  async function guardar() {
    const bps = porcentajeABps(pct);
    if (elegidos.length === 0) { setMsg({ error: true, texto: "Dejá al menos un medio de pago." }); return; }
    if (bps === null) { setMsg({ error: true, texto: "La comisión va de 0 a 100." }); return; }
    setOcupado(true); setMsg(null);
    const { error } = await getSupabase().rpc("set_sale_settings", { p_business: yo.business_id, p_methods: elegidos, p_product_bps: bps });
    setOcupado(false);
    setMsg(error ? { error: true, texto: error.message } : { error: false, texto: "Guardado." });
    if (!error) onCambio();
  }

  return (
    <div className="formulario">
      <div className="flex flex-col gap-2">
        <p className="titulo-tarjeta">Medios de pago que aceptás</p>
        <div className="grid grid-cols-2 gap-2">
          {MEDIOS_PAGO.map((m) => {
            const activo = elegidos.includes(m.valor);
            return (
              <button key={m.valor} type="button" className="opcion" aria-pressed={activo}
                onClick={() => { setMsg(null); setElegidos(activo ? elegidos.filter((x) => x !== m.valor) : [...elegidos, m.valor]); }}>
                <span className="flex items-center justify-between gap-2 font-semibold">{m.etiqueta}{activo && <Icono nombre="check" tam={16} />}</span>
              </button>
            );
          })}
        </div>
      </div>
      <Campo etiqueta="Comisión por vender productos (%)" ayuda="Con 0, lo que se vende en productos queda entero para la barbería. Se aplica a las ventas nuevas.">
        <input className="campo" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} />
      </Campo>
      <div className="flex flex-col gap-2">
        {msg && <p role={msg.error ? "alert" : "status"} className={`text-sm ${msg.error ? "text-red-600" : ""}`}>{msg.texto}</p>}
        <button className="boton" disabled={ocupado} onClick={() => void guardar()}>{ocupado ? "Guardando…" : "Guardar"}</button>
      </div>
    </div>
  );
}
