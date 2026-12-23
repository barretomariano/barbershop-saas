"use client";

import { useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { esquema } from "@/lib/esquema";
import { formatearARS } from "@/lib/dinero";
import { parsearMonto } from "@/lib/validacion";
import { CATEGORIAS_GASTO, MEDIOS_PAGO, type CategoriaGasto, type Gasto, type Membresia, type MedioPago, type Venta } from "@/lib/tipos";
import { Campo, EncabezadoHoja, Hoja } from "@/components/ui";

export type Mov = { tipo: "venta"; v: Venta } | { tipo: "gasto"; g: Gasto };

export const puedeTocar = (rol: Membresia["role"], tipo: Mov["tipo"]) => rol === "OWNER" || (rol === "MANAGER" && tipo === "gasto");

// Una venta o un gasto: el dueño cambia montos o lo anula. Sirve igual en todas las pantallas.
export default function Movimiento({ mov, rol, onCerrar, onCambio }: { mov: Mov; rol: Membresia["role"]; onCerrar: () => void; onCambio: () => void }) {
  const venta = mov.tipo === "venta" ? mov.v : null;
  const gasto = mov.tipo === "gasto" ? mov.g : null;
  const titulo = venta ? "Venta" : "Gasto";
  const editable = rol === "OWNER" && esquema.propinasYCorrecciones;
  const [monto, setMonto] = useState(String(venta?.amount ?? gasto?.amount ?? ""));
  const [propina, setPropina] = useState(String(venta?.tip || ""));
  const [medio, setMedio] = useState<MedioPago>(venta?.payment_method ?? "EFECTIVO");
  const [categoria, setCategoria] = useState<CategoriaGasto>(gasto?.category ?? "OTROS");
  const [detalle, setDetalle] = useState(gasto?.description ?? "");
  const [anulando, setAnulando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(fn: string, args: Record<string, unknown>) {
    setOcupado(true); setError(null);
    const { error: e } = await getSupabase().rpc(fn, args);
    setOcupado(false);
    if (e) { setError(e.message); return; }
    onCambio(); onCerrar();
  }

  function guardar() {
    const m = parsearMonto(monto);
    const p = propina.trim() === "" || propina.trim() === "0" ? 0 : parsearMonto(propina);
    if (!m || p === null) { setError("Escribí montos en pesos, sin decimales."); return; }
    void enviar(venta ? "edit_sale" : "edit_expense", venta
      ? { p_sale: venta.id, p_amount: m, p_payment: medio, p_tip: p }
      : { p_expense: gasto!.id, p_amount: m, p_category: categoria, p_description: detalle });
  }

  const anular = () => void enviar(venta ? "cancel_sale" : "cancel_expense",
    venta ? { p_sale: venta.id, p_reason: motivo } : { p_expense: gasto!.id, p_reason: motivo });

  return (
    <Hoja titulo={titulo} onCerrar={onCerrar}>
      <div className="formulario">
        <EncabezadoHoja titulo={titulo} detalle={venta ? (venta.service_name ?? "Sin servicio") : undefined} onCerrar={onCerrar} />
        {!editable && <p className="monto text-3xl">{formatearARS(venta?.amount ?? gasto!.amount)}</p>}
        {editable && !anulando && (
          <>
            <Campo etiqueta="Monto"><input className="campo text-xl" inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} /></Campo>
            {venta ? (
              <>
                <Campo etiqueta="Propina"><input className="campo" inputMode="numeric" placeholder="$ 0" value={propina} onChange={(e) => setPropina(e.target.value)} /></Campo>
                <Campo etiqueta="Medio de pago">
                  <select className="campo" value={medio} onChange={(e) => setMedio(e.target.value as MedioPago)}>
                    {MEDIOS_PAGO.map((x) => <option key={x.valor} value={x.valor}>{x.etiqueta}</option>)}
                  </select>
                </Campo>
              </>
            ) : (
              <>
                <Campo etiqueta="Categoría">
                  <select className="campo" value={categoria} onChange={(e) => setCategoria(e.target.value as CategoriaGasto)}>
                    {CATEGORIAS_GASTO.map((c) => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}
                  </select>
                </Campo>
                <Campo etiqueta="Detalle"><input className="campo" maxLength={200} value={detalle} onChange={(e) => setDetalle(e.target.value)} /></Campo>
              </>
            )}
            <button className="boton" disabled={ocupado} onClick={guardar}>Guardar cambios</button>
          </>
        )}
        {anulando ? (
          <>
            <div className="flex flex-wrap gap-2">
              {["Error de carga", "Monto equivocado", "Se devolvió el dinero"].map((t) => (
                <button key={t} type="button" className="chip" aria-pressed={motivo === t} onClick={() => setMotivo(t)}>{t}</button>
              ))}
            </div>
            <Campo etiqueta="Motivo"><input className="campo" maxLength={200} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Campo>
            <button className="boton" disabled={ocupado || motivo.trim().length < 3} onClick={anular}>Confirmar anulación</button>
            <button className="boton-fantasma" onClick={() => setAnulando(false)}>Volver</button>
          </>
        ) : (
          <button className="boton-fantasma text-red-600" onClick={() => setAnulando(true)}>Anular {titulo.toLowerCase()}</button>
        )}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
    </Hoja>
  );
}
