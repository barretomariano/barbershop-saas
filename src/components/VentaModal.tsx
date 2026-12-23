"use client";

import { esquema } from "@/lib/esquema";
import { useEffect, useMemo, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { formatearARS, formatearARSReal } from "@/lib/dinero";
import { explicarMontoInvalido, parsearMonto } from "@/lib/validacion";
import { MEDIOS_PAGO, TIPOS_ITEM, tipoDe, type Cliente, type MedioPago, type Membresia, type Servicio, type TipoItem } from "@/lib/tipos";
import {
  ESTADO_INICIAL, pasoAlcanzable, pasoCompleto, pasosDeVenta, siguientePaso, ventaLista, tocarItem, restarItem, totalItems, type EstadoVenta, type ItemElegido, type Paso,
} from "@/lib/venta";
import { EncabezadoHoja, Hoja, Icono, Cifra } from "@/components/ui";

// Datos de un turno que se está cobrando: el servicio y el cliente ya vienen definidos por el turno.
export interface TurnoACobrar { id: string; cliente: string; servicio: string | null; servicioId: string | null; precio: number | null; barbero: string }

interface Props {
  yo: Membresia;
  equipo: Membresia[];
  hayClientes: boolean;
  mediosPago: MedioPago[];
  porItems: boolean;
  turno?: TurnoACobrar | null;
  onCerrar: () => void;
  onRegistrada: () => void;
}
interface Resultado { amount: number; barber_amount: number | null; local_amount: number | null }

const ROTULO: Record<Exclude<Paso, "confirmar">, string> = { servicio: "Qué se vendió", pago: "Medio de pago", cliente: "Cliente" };
// Tiempo que el cartel de "Venta registrada" queda en pantalla antes de cerrarse solo.
const MS_CARTEL = 3000;
const etiquetaMedio = (m: MedioPago | null) => MEDIOS_PAGO.find((x) => x.valor === m)?.etiqueta ?? "";

export default function VentaModal({ yo, equipo, hayClientes, mediosPago, porItems, turno = null, onCerrar, onRegistrada }: Props) {
  const gestion = yo.role !== "BARBER";
  const medios = MEDIOS_PAGO.filter((m) => mediosPago.includes(m.valor));
  const pasos = useMemo(() => pasosDeVenta(hayClientes, Boolean(turno), porItems), [hayClientes, turno, porItems]);
  // Si la barbería acepta un solo medio, ya viene elegido. Un turno llega con su servicio y precio.
  const inicial = useMemo<EstadoVenta>(() => ({
    ...ESTADO_INICIAL,
    medio: mediosPago.length === 1 ? mediosPago[0] : null,
    ...(turno ? (turno.servicioId && turno.precio
      ? { items: [{ id: turno.servicioId, qty: 1 }], monto: String(turno.precio) }
      : { monto: turno.precio ? String(turno.precio) : "", otroMonto: Boolean(turno.precio) }) : {}),
  }), [turno, mediosPago]);

  const [e, setE] = useState<EstadoVenta>(inicial);
  const [paso, setPaso] = useState<Paso>(() => siguientePaso(pasos, inicial));
  const [servicios, setServicios] = useState<Servicio[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [barbero, setBarbero] = useState(yo.id);
  const [editandoMonto, setEditandoMonto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [conNota, setConNota] = useState(false); // la nota es opcional: se abre desde la confirmación
  // Misma clave hasta que la venta se guarde: un doble toque no la duplica.
  const clave = useRef<string>(crypto.randomUUID());

  useEffect(() => {
    if (turno && !porItems) return;
    let vivo = true;
    void Promise.resolve(getSupabase().from("services").select("*")
      .eq("business_id", yo.business_id).eq("active", true).order("name"))
      .then(({ data }) => { if (vivo) setServicios((data as Servicio[]) ?? []); });
    return () => { vivo = false; };
  }, [yo.business_id, turno, porItems]);

  useEffect(() => {
    if (!hayClientes || turno) return;
    let vivo = true;
    void Promise.resolve(getSupabase().from("clients").select("id,business_id,name,phone,notes,active")
      .eq("business_id", yo.business_id).eq("active", true).order("name"))
      .then(({ data }) => { if (vivo) setClientes((data as Cliente[]) ?? []); });
    return () => { vivo = false; };
  }, [yo.business_id, hayClientes, turno]);

  const montoNum = parsearMonto(e.monto);
  const listo = ventaLista(pasos, e);

  // Aplica un cambio y salta al primer paso que falte.
  function aplicar(cambio: Partial<EstadoVenta>, avanzar = true) {
    const nuevo = { ...e, ...cambio };
    setE(nuevo);
    setError(null);
    (document.activeElement as HTMLElement | null)?.blur?.(); // al cambiar de paso, el teclado se cierra
    if (avanzar) setPaso(siguientePaso(pasos, nuevo));
  }

  const detalleItems = e.items
    .map((i) => { const s = servicios.find((x) => x.id === i.id); return s ? `${s.name}${i.qty > 1 ? ` ×${i.qty}` : ""}` : null; })
    .filter(Boolean).join(" + ") || (turno?.servicio ?? "");

  const valorDe = (p: Exclude<Paso, "confirmar">): string => {
    if (p === "servicio") {
      if (montoNum === null || (e.items.length === 0 && !e.otroMonto)) return "Elegí uno o varios";
      return `${e.items.length > 0 ? detalleItems : "Otro monto"} · ${formatearARSReal(montoNum)}`;
    }
    if (p === "pago") return e.medio ? etiquetaMedio(e.medio) : "Cómo pagó";
    return e.clienteElegido ? (clientes.find((c) => c.id === e.clienteId)?.name ?? "Sin cliente") : "Quién fue atendido";
  };

  function cambiarItems(items: ItemElegido[]) {
    const total = totalItems(items, servicios);
    setE({ ...e, items, otroMonto: false, monto: total ? String(total) : "" });
    setError(null);
  }

  const [propina, setPropina] = useState("");
  const [otraPropina, setOtraPropina] = useState(false);
  const conPropina = porItems && esquema.propinasYCorrecciones;
  const propinaNum = propina === "" ? 0 : parsearMonto(propina);

  // El cartel de venta registrada se cierra solo a los 3 segundos.
  // (onCerrar viaja por una ref para que un redibujado del padre no reinicie la cuenta.)
  const cerrarRef = useRef(onCerrar);
  useEffect(() => { cerrarRef.current = onCerrar; }, [onCerrar]);
  useEffect(() => {
    if (!resultado) return;
    const t = window.setTimeout(() => cerrarRef.current(), MS_CARTEL);
    return () => window.clearTimeout(t);
  }, [resultado]);

  async function registrar() {
    if (!montoNum || !e.medio || enviando || propinaNum === null) return;
    setEnviando(true);
    setError(null);
    const sb = getSupabase();
    if (turno && !porItems) {
      const { error: err } = await sb.rpc("charge_appointment", { p_appointment: turno.id, p_amount: montoNum, p_payment: e.medio, p_idempotency_key: clave.current });
      setEnviando(false);
      if (err) { setError(err.message); return; }
      setResultado({ amount: montoNum, barber_amount: null, local_amount: null });
      onRegistrada();
      return;
    }
    const comunes = { p_business: yo.business_id, p_barber_membership: barbero, p_amount: montoNum, p_payment: e.medio,
      p_idempotency_key: clave.current, p_client: e.clienteId || null, p_note: e.nota.trim() || null };
    const { data: id, error: err } = porItems
      ? await sb.rpc("register_ticket", { ...comunes, p_items: e.items, p_appointment: turno?.id ?? null, ...(conPropina ? { p_tip: propinaNum } : {}) })
      : await sb.rpc("register_sale", { ...comunes, p_service: e.items[0]?.id ?? null });
    if (err) { setError(err.message); setEnviando(false); return; }
    const { data: venta } = await sb.from("sales").select("amount,barber_amount,local_amount").eq("id", id).single();
    setResultado((venta as Resultado | null) ?? { amount: montoNum, barber_amount: null, local_amount: null });
    setEnviando(false);
    onRegistrada();
  }

  const titulo = turno ? "Cobrar turno" : "Nueva venta";

  if (resultado) {
    return (
      <Hoja titulo={titulo} onCerrar={onCerrar}>
        <div role="status" className="flex flex-col items-center gap-3 py-6 text-center">
          <span className="grid place-items-center rounded-full" style={{ width: 68, height: 68, background: "var(--acento)", color: "var(--tinta-acento)" }}>
            <Icono nombre="check" tam={34} />
          </span>
          <p className="texto-suave text-sm">Venta registrada</p>
          <Cifra max={48} texto={formatearARSReal(resultado.amount)} />
          {resultado.barber_amount !== null && resultado.local_amount !== null && (
            <p className="texto-suave text-sm">
              {gestion ? `Barbero ${formatearARSReal(resultado.barber_amount)} · Local ${formatearARSReal(resultado.local_amount)}` : `Te corresponden ${formatearARSReal(resultado.barber_amount)}`}
            </p>
          )}
        </div>
        <button className="boton" onClick={onCerrar}>Listo</button>
      </Hoja>
    );
  }

  return (
    <Hoja titulo={titulo} onCerrar={onCerrar}>
      <EncabezadoHoja titulo={titulo} detalle={turno ? `${turno.cliente}${turno.servicio ? ` · ${turno.servicio}` : ""}` : "Un paso por vez, sin vueltas."} onCerrar={onCerrar} />

      {gestion && !turno && (
        <label className="mb-3 flex items-center justify-between gap-3 text-sm">
          <span className="texto-suave font-semibold">Atendió</span>
          <select className="campo" style={{ width: "auto", minWidth: 150, minHeight: 42 }} value={barbero} onChange={(ev) => setBarbero(ev.target.value)}>
            {equipo.map((b) => <option key={b.id} value={b.id}>{b.display_name}</option>)}
          </select>
        </label>
      )}

      <div className="flex flex-col gap-2">
        {pasos.map((p, i) => {
          const hecho = pasoCompleto(p, e);
          const alcanzable = pasoAlcanzable(pasos, p, e);
          const estado = paso === p ? "activo" : hecho ? "hecho" : "bloqueado";
          return (
            <div key={p} className="flex flex-col gap-2">
              <button className="paso" data-estado={estado} disabled={estado === "bloqueado" || !alcanzable}
                aria-expanded={paso === p} onClick={() => setPaso(p)}>
                <span className="paso-num">{hecho && paso !== p ? <Icono nombre="check" tam={14} /> : i + 1}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="texto-suave text-xs font-semibold">{ROTULO[p]}</span>
                  <span className="truncate text-[15px] font-semibold" style={{ color: hecho ? "var(--texto)" : "var(--suave)" }}>{valorDe(p)}</span>
                </span>
                {hecho && paso !== p && <span className="texto-suave text-xs font-semibold">Cambiar</span>}
              </button>

              {paso === p && p === "servicio" && (
                <PanelItems catalogo={servicios} e={e} porItems={porItems} medios={medios} total={montoNum}
                  montoInvalido={explicarMontoInvalido(e.monto)}
                  onItem={(s) => {
                    const items = tocarItem(e.items, s, porItems);
                    // Sin venta por ítems se mantiene el flujo anterior: un toque y sigue.
                    if (!porItems) aplicar({ items, otroMonto: false, monto: String(s.default_price) });
                    else cambiarItems(items);
                  }}
                  onRestar={(id) => cambiarItems(restarItem(e.items, id))}
                  onOtro={() => setE({ ...e, items: [], otroMonto: true, monto: "" })}
                  onMonto={(m) => setE({ ...e, monto: m, otroMonto: true })}
                  onPago={(medio) => aplicar({ medio })}
                  onContinuar={() => aplicar(servicios.length === 0 ? { otroMonto: true } : {})} />
              )}
              {paso === p && p === "pago" && (
                <div className="grid grid-cols-2 gap-2">
                  {medios.map((m) => (
                    <button key={m.valor} className="opcion" aria-pressed={e.medio === m.valor} onClick={() => aplicar({ medio: m.valor })}>
                      <span className="font-semibold">{m.etiqueta}</span>
                    </button>
                  ))}
                </div>
              )}
              {paso === p && p === "cliente" && (
                <PanelCliente clientes={clientes} elegido={e.clienteId}
                  onElegir={(id) => aplicar({ clienteElegido: true, clienteId: id })} />
              )}
            </div>
          );
        })}
      </div>

      {paso === "confirmar" && listo && montoNum !== null && (
        <div className="mt-4 flex flex-col gap-3">
          <div className="flex items-end justify-between gap-3 rounded-[24px] p-4" style={{ background: "var(--sup-2)" }}>
            <div className="min-w-0 flex-1">
              <p className="texto-suave text-xs font-semibold">Total a cobrar</p>
              {editandoMonto ? (
                <input className="campo mt-1 text-xl" style={{ width: 170 }} inputMode="numeric" autoFocus value={e.monto}
                  onChange={(ev) => setE({ ...e, monto: ev.target.value })} aria-label="Monto cobrado" />
              ) : (
                <Cifra max={36} texto={formatearARSReal(montoNum)} />
              )}
            </div>
            <button className="boton-fantasma inline-flex items-center gap-2" onClick={() => setEditandoMonto((v) => !v)}>
              <Icono nombre="editar" tam={16} /> {editandoMonto ? "Listo" : "Editar monto"}
            </button>
          </div>
          {explicarMontoInvalido(e.monto) && <p role="alert" className="text-sm text-red-600">{explicarMontoInvalido(e.monto)}</p>}
          {conPropina && (
            <div className="flex flex-col gap-2">
              <p className="texto-suave text-xs font-semibold">Propina (aparte, sin comisión)</p>
              <div className="flex flex-wrap gap-2">
                {["", "500", "1000", "2000"].map((v) => (
                  <button key={v} type="button" className="chip" aria-pressed={!otraPropina && propina === v} onClick={() => { setPropina(v); setOtraPropina(false); }}>
                    {v ? formatearARS(Number(v)) : "Sin"}
                  </button>
                ))}
                <button type="button" className="chip" aria-pressed={otraPropina} onClick={() => { setPropina(""); setOtraPropina(true); }}>Otra</button>
              </div>
              {otraPropina && <input className="campo" inputMode="numeric" autoFocus placeholder="$ 0" value={propina} onChange={(ev) => setPropina(ev.target.value)} aria-label="Monto de la propina" />}
              {propinaNum === null && <p role="alert" className="text-sm text-red-600">Escribí la propina en pesos, sin decimales.</p>}
            </div>
          )}
          {!turno && (conNota ? (
            <textarea className="campo" maxLength={200} autoFocus placeholder="Ej. Pidió la máquina en 2, vuelve en 3 semanas" value={e.nota}
              onChange={(ev) => setE({ ...e, nota: ev.target.value })} aria-label="Nota de la venta" />
          ) : (
            <button className="text-sm font-semibold underline self-start" onClick={() => setConNota(true)}>Agregar nota (opcional)</button>
          ))}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <button className="boton" onClick={registrar} disabled={enviando || !montoNum || propinaNum === null}>{enviando ? "Registrando…" : turno ? "Cobrar turno" : "Registrar venta"}</button>
        </div>
      )}
      {paso !== "confirmar" && error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    </Hoja>
  );
}

// Todo en una sola pantalla: se marcan servicios, adicionales y productos, y al tocar el medio de pago se avanza.
function PanelItems({ catalogo, e, porItems, medios, total, montoInvalido, onItem, onRestar, onOtro, onMonto, onPago, onContinuar }: {
  catalogo: Servicio[]; e: EstadoVenta; porItems: boolean; medios: { valor: MedioPago; etiqueta: string }[];
  total: number | null; montoInvalido: string | null;
  onItem: (s: Servicio) => void; onRestar: (id: string) => void; onOtro: () => void; onMonto: (m: string) => void;
  onPago: (m: MedioPago) => void; onContinuar: () => void;
}) {
  const listas = TIPOS_ITEM.filter((t) => catalogo.some((s) => tipoDe(s) === t.valor) && (porItems || t.valor === "SERVICIO"));
  const [elegida, setElegida] = useState<TipoItem>("SERVICIO");
  const lista = listas.some((t) => t.valor === elegida) ? elegida : (listas[0]?.valor ?? "SERVICIO");
  const soloMonto = listas.length === 0;
  const marcados = (t: TipoItem) => e.items.reduce((n, i) => n + (catalogo.some((s) => s.id === i.id && tipoDe(s) === t) ? i.qty : 0), 0);

  return (
    <div className="flex flex-col gap-2">
      {listas.length > 1 && (
        <div role="group" aria-label="Listas" className="flex gap-2">
          {listas.map((t) => (
            <button key={t.valor} type="button" className="opcion flex-1 items-center text-center" style={{ minHeight: 46, paddingInline: 6 }}
              aria-pressed={lista === t.valor} onClick={() => setElegida(t.valor)}>
              <span className="text-sm font-semibold">{t.lista}{marcados(t.valor) > 0 ? ` (${marcados(t.valor)})` : ""}</span>
            </button>
          ))}
        </div>
      )}
      {!soloMonto && (
        <div className="grid grid-cols-2 gap-2">
          {catalogo.filter((s) => tipoDe(s) === lista).map((s) => {
            const qty = e.items.find((i) => i.id === s.id)?.qty ?? 0;
            return (
              <div key={s.id} className="relative flex">
                <button className="opcion w-full" style={qty > 0 && tipoDe(s) === "PRODUCTO" ? { paddingRight: 52 } : undefined}
                  aria-pressed={qty > 0} onClick={() => onItem(s)}>
                  <span className="font-semibold">{s.name}{qty > 1 ? ` ×${qty}` : ""}</span>
                  <span className="texto-suave text-sm">{formatearARSReal(s.default_price)}</span>
                </button>
                {qty > 0 && tipoDe(s) === "PRODUCTO" && (
                  <button type="button" className="chip absolute right-2 top-1/2 -translate-y-1/2" style={{ width: 38, padding: 0 }}
                    aria-label={`Quitar una unidad de ${s.name}`} onClick={() => onRestar(s.id)}>−</button>
                )}
              </div>
            );
          })}
          {lista === "SERVICIO" && e.items.length === 0 && (
            <button className="opcion" aria-pressed={e.otroMonto} onClick={onOtro}>
              <span className="font-semibold">Otro monto</span>
              <span className="texto-suave text-sm">Lo escribo yo</span>
            </button>
          )}
        </div>
      )}
      {(soloMonto || (e.otroMonto && e.items.length === 0)) && (
        <div className="flex flex-col gap-2">
          {soloMonto && <p className="texto-suave text-sm">Todavía no hay servicios cargados: ingresá el monto a mano.</p>}
          <input className="campo text-2xl" inputMode="numeric" placeholder="$ 0" autoFocus={!soloMonto} value={e.monto}
            onChange={(ev) => onMonto(ev.target.value)} aria-label="Monto cobrado" />
          {montoInvalido && <p role="alert" className="text-sm text-red-600">{montoInvalido}</p>}
          <button className="boton-chico" style={{ minHeight: 48 }} disabled={total === null} onClick={onContinuar}>Continuar</button>
        </div>
      )}
      {porItems && e.items.length > 0 && total !== null && (
        <div className="barra-cobro">
          <p className="flex items-baseline justify-between gap-3">
            <span className="texto-suave text-sm font-semibold">{e.medio ? "Total" : "Tocá cómo pagó"}</span>
            <span className="monto text-2xl">{formatearARSReal(total)}</span>
          </p>
          {e.medio ? (
            <button className="boton" onClick={onContinuar}>Continuar</button>
          ) : (
            <div className="flex flex-wrap gap-2">
              {medios.map((m) => <button key={m.valor} className="boton-chico flex-1" style={{ minHeight: 48 }} onClick={() => onPago(m.valor)}>{m.etiqueta}</button>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PanelCliente({ clientes, elegido, onElegir }: { clientes: Cliente[]; elegido: string; onElegir: (id: string) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <button className="opcion" style={{ minHeight: 52 }} onClick={() => onElegir("")}><span className="font-semibold">Sin cliente</span></button>
      {clientes.length > 0 && (
        <select className="campo" value={elegido} onChange={(ev) => { if (ev.target.value) onElegir(ev.target.value); }} aria-label="Elegir cliente">
          <option value="">Elegir cliente…</option>
          {clientes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}
    </div>
  );
}
