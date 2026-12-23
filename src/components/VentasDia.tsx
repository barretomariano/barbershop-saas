"use client";

import Movimiento, { puedeTocar, type Mov } from "@/components/Movimiento";
import Propinas from "@/components/Propinas";
import PorBarbero from "@/components/PorBarbero";
import Avisos from "@/components/Avisos";
import type { Destino } from "@/lib/navegacion";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { formatearARS, formatearHora } from "@/lib/dinero";
import { hoyAR, rangoPeriodo } from "@/lib/periodos";
import { celdasDelMes, mesDe, nivelCarga, nombreMes, numeroDelDia, rangoMes, sumarMeses } from "@/lib/calendario";
import { fechaLarga, horaCorta, rangoDia, sumarDias } from "@/lib/turnos";
import { movimientosPorDia, partesDelDia, traerTodo, type MovDia } from "@/lib/ventasDia";
import { CATEGORIAS_GASTO, MEDIOS_PAGO, type FilaResumenGastos, type FilaResumenVentas, type Gasto, type Membresia, type Venta } from "@/lib/tipos";
import { Esqueleto, Tarjeta } from "@/components/capsulas";
import { Icono, Cifra, Hoja, EncabezadoHoja } from "@/components/ui";

interface Props { yo: Membresia; equipo: Membresia[]; refresco?: number; irA: (d: Destino) => void }

const etiquetaCategoria = (c: string) => CATEGORIAS_GASTO.find((x) => x.valor === c)?.etiqueta ?? c;
const etiquetaMedio = (m: string) => MEDIOS_PAGO.find((x) => x.valor === m)?.etiqueta ?? m;

// Pantalla principal: SIEMPRE un solo día. Qué entró, qué salió, quién vendió, a qué hora y cuánto le toca a cada uno.
// El calendario muestra de un vistazo cuántos cortes hubo cada día y si hubo gastos.
export default function VentasDia({ yo, equipo, refresco = 0, irA }: Props) {
  const [verCuenta, setVerCuenta] = useState(false);
  const gestion = yo.role !== "BARBER";
  const hoy = useMemo(() => hoyAR(), [refresco]); // eslint-disable-line react-hooks/exhaustive-deps
  const [fecha, setFecha] = useState(hoy);
  const [abierto, setAbierto] = useState(false);
  const [mesVista, setMesVista] = useState(mesDe(hoy));

  const [ventas, setVentas] = useState<Venta[]>([]);
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [filasV, setFilasV] = useState<FilaResumenVentas[]>([]);
  const [filasG, setFilasG] = useState<FilaResumenGastos[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mov, setMov] = useState<Mov | null>(null);
  const [version, setVersion] = useState(0);
  const recargar = useCallback(() => setVersion((v) => v + 1), []);

  const [mes, setMes] = useState<Map<string, MovDia>>(new Map());

  // Detalle del día elegido. Los totales los calcula la base de datos sobre todas las ventas válidas del día.
  useEffect(() => {
    const r = rangoDia(fecha);
    if (!r) return;
    let vivo = true;
    const sb = getSupabase();
    void Promise.all([
      sb.from("sales")
        .select("*")
        .eq("business_id", yo.business_id).gte("sold_at", r.desde).lt("sold_at", r.hasta)
        .order("sold_at", { ascending: false }).limit(300),
      sb.rpc("resumen_ventas", { p_business: yo.business_id, p_desde: r.desde, p_hasta: r.hasta }),
      gestion
        ? sb.from("expenses").select("id,category,description,amount,spent_at,status,cancel_reason")
          .eq("business_id", yo.business_id).gte("spent_at", r.desde).lt("spent_at", r.hasta).order("spent_at", { ascending: false }).limit(200)
        : Promise.resolve({ data: [], error: null }),
      gestion ? sb.rpc("resumen_gastos", { p_business: yo.business_id, p_desde: r.desde, p_hasta: r.hasta }) : Promise.resolve({ data: [], error: null }),
    ]).then(([v, rv, g, rg]) => {
      if (!vivo) return;
      if (v.error || rv.error || g.error || rg.error) setError("No se pudieron cargar los datos del día.");
      else {
        setError(null);
        setVentas((v.data as Venta[]) ?? []);
        setFilasV((rv.data as FilaResumenVentas[]) ?? []);
        setGastos((g.data as Gasto[]) ?? []);
        setFilasG((rg.data as FilaResumenGastos[]) ?? []);
      }
      setCargando(false);
    });
    return () => { vivo = false; };
  }, [fecha, version, refresco, yo.business_id, gestion]);

  // Movimiento de cada día del mes (solo para el calendario; se pide al abrirlo).
  useEffect(() => {
    if (!abierto) return;
    const r = rangoMes(mesVista);
    if (!r) return;
    let vivo = true;
    const sb = getSupabase();
    void Promise.all([
      traerTodo<{ sold_at: string; amount: number; status: "VALID" | "CANCELED" }>((d, h) =>
        sb.from("sales").select("sold_at,amount,status").eq("business_id", yo.business_id).gte("sold_at", r.desde).lt("sold_at", r.hasta).order("sold_at").range(d, h)),
      gestion
        ? traerTodo<{ spent_at: string; amount: number; status: "VALID" | "CANCELED" }>((d, h) =>
          sb.from("expenses").select("spent_at,amount,status").eq("business_id", yo.business_id).gte("spent_at", r.desde).lt("spent_at", r.hasta).order("spent_at").range(d, h))
        : Promise.resolve({ filas: [], error: false }),
    ]).then(([v, g]) => {
      if (vivo && !v.error && !g.error) setMes(movimientosPorDia(v.filas, g.filas));
    });
    return () => { vivo = false; };
  }, [abierto, mesVista, version, refresco, yo.business_id, gestion]);

  const entro = filasV.reduce((s, f) => s + f.vendido, 0);
  const cantidad = filasV.reduce((s, f) => s + f.cantidad, 0);
  const paraBarbero = filasV.reduce((s, f) => s + f.para_barbero, 0);
  const paraLocal = filasV.reduce((s, f) => s + f.para_local, 0);
  const salio = filasG.reduce((s, f) => s + f.total, 0);
  const nombre = (id: string) => equipo.find((m) => m.id === id)?.display_name ?? "—";
  const puedeAnular = yo.role === "OWNER";

  const partes = partesDelDia(filasV, ventas, equipo);
  const bajarA = (id: string) => () => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  function elegir(d: string) { setCargando(true); setFecha(d); setMesVista(mesDe(d)); }

  const titulo = fecha === hoy ? "Hoy" : fecha === sumarDias(hoy, -1) ? "Ayer" : null;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <button className="chip" style={{ width: 46, padding: 0, display: "grid", placeItems: "center" }} aria-label="Día anterior" onClick={() => elegir(sumarDias(fecha, -1))}><Icono nombre="volver" tam={18} /></button>
        <button className="chip-titulo flex flex-col items-center leading-tight" style={{ minHeight: 52 }} aria-expanded={abierto} aria-label="Elegir otro día" onClick={() => setAbierto((v) => !v)}>
          <span className="flex items-center gap-2"><Icono nombre="agenda" tam={18} />{titulo ?? "Día"}</span>
          <span className="texto-suave text-xs font-medium first-letter:uppercase">{fechaLarga(fecha)}</span>
        </button>
        <button className="chip" style={{ width: 46, padding: 0, display: "grid", placeItems: "center" }} aria-label="Día siguiente" disabled={fecha >= hoy} onClick={() => elegir(sumarDias(fecha, 1))}><Icono nombre="siguiente" tam={18} /></button>
      </div>

      {abierto && (
        <CalendarioMovimientos mes={mesVista} fecha={fecha} hoy={hoy} datos={mes} gestion={gestion}
          onMes={setMesVista} onDia={(d) => { elegir(d); setAbierto(false); }} />
      )}
      {fecha !== hoy && !abierto && <button className="text-sm font-semibold underline self-center" onClick={() => elegir(hoy)}>Volver a hoy</button>}

      {mov && <Movimiento mov={mov} rol={yo.role} onCerrar={() => setMov(null)} onCambio={recargar} />}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {cargando ? <><Esqueleto alto={150} /><Esqueleto alto={110} /></> : (
        <>
          <Tarjeta titulo={gestion ? "Entró" : "Vendiste"} tono="color" ir={bajarA("ventas-dia")}>
            <Cifra max={48} texto={formatearARS(entro)} />
            <p className="texto-suave text-sm">{cantidad} {cantidad === 1 ? "venta" : "ventas"}{cantidad > 0 ? ` · ${formatearARS(Math.round(entro / cantidad))} cada uno` : ""}</p>
          </Tarjeta>

          {gestion ? (
            <div className="grid grid-cols-2 gap-3">
              <Tarjeta titulo="Salió" ancho={1} ir={bajarA("gastos-dia")}><Cifra max={24} texto={formatearARS(salio)} /><p className="texto-suave text-xs">gastos del día</p></Tarjeta>
              <Tarjeta titulo="Para barberos" ancho={1} ir={bajarA("por-barbero")}><Cifra max={24} texto={formatearARS(paraBarbero)} /><p className="texto-suave text-xs">comisiones</p></Tarjeta>
              <Tarjeta titulo="Para el local" ancho={1} ir={() => setVerCuenta(true)}><Cifra max={24} texto={formatearARS(paraLocal)} /><p className="texto-suave text-xs">antes de gastos</p></Tarjeta>
              <Tarjeta titulo="Queda en el local" ancho={1} tono="tinta" ir={() => setVerCuenta(true)}><Cifra max={24} texto={formatearARS(paraLocal - salio)} /><p className="texto-suave text-xs">después de gastos</p></Tarjeta>
            </div>
          ) : (
            <Tarjeta titulo="Te corresponde" tono="tinta" ir={bajarA("por-barbero")}><Cifra max={30} texto={formatearARS(paraBarbero)} /></Tarjeta>
          )}

          {fecha === hoy && <Avisos yo={yo} version={version + refresco} irA={irA} />}

          <PorBarbero partes={partes} gestion={gestion} />

          {verCuenta && (
            <Hoja titulo="Cómo se llega a lo que queda" onCerrar={() => setVerCuenta(false)}>
              <EncabezadoHoja titulo="Cómo se llega a lo que queda" detalle={fechaLarga(fecha)} onCerrar={() => setVerCuenta(false)} />
              <dl className="flex flex-col gap-2">
                {([["Entró", entro], ["Menos comisiones de barberos", paraBarbero], ["Para el local", paraLocal], ["Menos gastos del día", salio], ["Queda en el local", paraLocal - salio]] as const).map(([t, v]) => (
                  <div key={t} className="flex justify-between gap-3"><dt>{t}</dt><dd className="monto">{formatearARS(v)}</dd></div>
                ))}
              </dl>
              <button className="boton-chico mt-4" onClick={() => { setVerCuenta(false); irA("gastos"); }}>Ir a Gastos</button>
            </Hoja>
          )}

          <Propinas negocio={yo.business_id} equipo={equipo} version={version + refresco} rangos={[
            { etiqueta: fecha === hoy ? "Hoy" : "Ese día", ...rangoDia(fecha)! },
            { etiqueta: "Semana", desde: rangoPeriodo("semana", new Date(rangoDia(fecha)!.desde)).desde, hasta: rangoDia(fecha)!.hasta },
            { etiqueta: "Mes", desde: rangoPeriodo("mes", new Date(rangoDia(fecha)!.desde)).desde, hasta: rangoDia(fecha)!.hasta },
          ]} />

          <div id="ventas-dia" className="ancla flex flex-col gap-2">
            <p className="titulo-tarjeta px-2">Ventas del día</p>
            {ventas.length === 0 ? <p className="texto-suave px-2 text-sm">No hay ventas este día.</p> : (
              <ul className="grupo-ajustes">
                {ventas.map((v) => (
                  <li key={v.id} className="fila-ajuste" style={{ cursor: "default", alignItems: "flex-start" }}>
                    <span className="flex min-w-0 flex-1 flex-col" style={v.status === "CANCELED" ? { textDecoration: "line-through", opacity: 0.55 } : undefined}>
                      <span className="truncate font-semibold">{v.service_name ?? "Sin servicio"}</span>
                      <span className="texto-suave text-xs">{horaCorta(v.sold_at)} · {nombre(v.barber_membership_id)} · {etiquetaMedio(v.payment_method)}{v.tip ? ` · propina ${formatearARS(v.tip)}` : ""}</span>
                      <span className="texto-suave text-xs">
                        {gestion ? `Barbero ${formatearARS(v.barber_amount)} · Local ${formatearARS(v.local_amount)}` : `Te toca ${formatearARS(v.barber_amount)}`}
                      </span>
                      {v.status === "CANCELED" && <span className="text-xs">Anulada: {v.cancel_reason}</span>}
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <span className="monto text-lg">{formatearARS(v.amount)}</span>
                      {puedeAnular && v.status === "VALID" && <button className="chip" onClick={() => setMov({ tipo: "venta", v })}>Editar</button>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {gestion && (
            <div id="gastos-dia" className="ancla flex flex-col gap-2">
              <p className="titulo-tarjeta px-2">Gastos del día</p>
              {gastos.length === 0 ? <p className="texto-suave px-2 text-sm">No hay gastos este día.</p> : (
                <ul className="grupo-ajustes">
                  {gastos.map((g) => (
                    <li key={g.id} className="fila-ajuste" style={{ cursor: "default", alignItems: "flex-start" }}>
                      <span className="flex min-w-0 flex-1 flex-col" style={g.status === "CANCELED" ? { textDecoration: "line-through", opacity: 0.55 } : undefined}>
                        <span className="truncate font-semibold">{etiquetaCategoria(g.category)}</span>
                        <span className="texto-suave text-xs">{formatearHora(g.spent_at)}{g.description ? ` · ${g.description}` : ""}</span>
                      </span>
                      <span className="flex flex-col items-end gap-1">
                        <span className="monto text-lg">{formatearARS(g.amount)}</span>
                        {g.status === "VALID" && puedeTocar(yo.role, "gasto") && <button className="chip" onClick={() => setMov({ tipo: "gasto", g })}>Editar</button>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

// Calendario del mes: cada día muestra cuántos cortes hubo (número), cuánto se vendió (monto corto) y si hubo gastos (punto).
function CalendarioMovimientos({ mes, fecha, hoy, datos, gestion, onMes, onDia }: {
  mes: string; fecha: string; hoy: string; datos: Map<string, MovDia>; gestion: boolean; onMes: (m: string) => void; onDia: (d: string) => void;
}) {
  const maximo = Math.max(1, ...Array.from(datos.values()).map((d) => d.cantidad));
  const [nombreSolo, anio] = nombreMes(mes).split(" de ");
  const esFuturo = (d: string) => d > hoy;
  return (
    <div className="tarjeta flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <button className="chip" style={{ width: 44, padding: 0, display: "grid", placeItems: "center" }} aria-label="Mes anterior" onClick={() => onMes(sumarMeses(mes, -1))}><Icono nombre="volver" tam={18} /></button>
        <p className="titulo text-lg font-semibold capitalize">{nombreSolo} {anio}</p>
        <button className="chip" style={{ width: 44, padding: 0, display: "grid", placeItems: "center" }} aria-label="Mes siguiente" disabled={mes >= mesDe(hoy)} onClick={() => onMes(sumarMeses(mes, 1))}><Icono nombre="siguiente" tam={18} /></button>
      </div>
      <div className="rejilla-semana" aria-hidden="true">
        {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => <span key={i} className="cabeza-dia">{d}</span>)}
      </div>
      <div className="rejilla-mes">
        {celdasDelMes(mes).map((d, i) => {
          if (!d) return <span key={`v${i}`} className="celda-dia" data-vacia="true" />;
          const x = datos.get(d);
          const c = x?.cantidad ?? 0;
          return (
            <button key={d} className="celda-dia celda-mov" data-hoy={d === hoy} data-nivel={nivelCarga(c, maximo)} aria-pressed={d === fecha} disabled={esFuturo(d)}
              aria-label={`${numeroDelDia(d)}: ${c === 0 ? "sin ventas" : `${c} ventas, ${formatearARS(x?.vendido ?? 0)}`}${gestion && x && x.gastado > 0 ? `, gastos ${formatearARS(x.gastado)}` : ""}`}
              onClick={() => onDia(d)}>
              <span>{numeroDelDia(d)}</span>
              <span className="mini-n">{c > 0 ? c : ""}</span>
              <span className="puntos">
                {c > 0 && <span className="punto" />}
                {gestion && (x?.gastado ?? 0) > 0 && <span className="punto" data-tipo="pendiente" />}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between text-xs" style={{ color: "var(--suave)" }}>
        <span className="flex items-center gap-1.5"><i className="punto" style={{ display: "inline-block" }} /> hubo ventas (el número es la cantidad)</span>
        {gestion && <span className="flex items-center gap-1.5"><i className="punto" data-tipo="pendiente" style={{ display: "inline-block" }} /> hubo gastos</span>}
      </div>
    </div>
  );
}
