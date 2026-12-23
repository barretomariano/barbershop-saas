-- Propinas (aparte de la venta: sin comisión y enteras para quien atendió) y correcciones del dueño:
-- puede anular y cambiar montos de ventas y gastos en cualquier momento. Se aplica después de la 17.

alter table public.sales add column tip integer not null default 0 check (tip between 0 and 10000000);

drop function public.register_ticket(uuid, uuid, public.payment_method, uuid, jsonb, integer, text, uuid, uuid);
create function public.register_ticket(
  p_business uuid,
  p_barber_membership uuid,
  p_payment public.payment_method,
  p_idempotency_key uuid,
  p_items jsonb default '[]',
  p_amount integer default null,
  p_note text default null,
  p_client uuid default null,
  p_appointment uuid default null,
  p_tip integer default 0
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_caller_role public.business_role;
  v_seller public.memberships%rowtype;
  v_appt public.appointments%rowtype;
  v_model public.commission_model;
  v_bps integer;
  v_pbps integer;
  v_lines jsonb;
  v_list_serv bigint; v_list_prod bigint;
  v_total integer; v_serv integer; v_prod integer;
  v_barber_serv integer; v_barber_prod integer;
  v_main uuid; v_names text;
  v_id uuid;
  r record;
  v_used_s integer := 0; v_used_p integer := 0; v_loc_s integer := 0; v_loc_p integer := 0;
  v_part integer; v_local integer;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión para registrar ventas.'; end if;
  select m.role into v_caller_role from public.memberships m
   where m.business_id = p_business and m.user_id = auth.uid() and m.active;
  if v_caller_role is null then raise exception 'No tenés acceso a este negocio.'; end if;

  if p_appointment is not null then
    select * into v_appt from public.appointments a where a.id = p_appointment and a.business_id = p_business for update;
    if not found or not private.can_manage_appointment(v_appt.business_id, v_appt.barber_membership_id) then
      raise exception 'No tenés permiso para cobrar este turno.';
    end if;
    if v_appt.status = 'PAID' then return v_appt.sale_id; end if;
    if v_appt.status not in ('SCHEDULED', 'DONE') then raise exception 'Este turno fue cancelado y no se puede cobrar.'; end if;
    p_barber_membership := v_appt.barber_membership_id;
    p_client := v_appt.client_id;
  end if;

  select * into v_seller from public.memberships m
   where m.id = p_barber_membership and m.business_id = p_business and m.active;
  if not found then raise exception 'La persona indicada no existe en este negocio.'; end if;
  if v_caller_role = 'BARBER' and v_seller.user_id <> auth.uid() then
    raise exception 'Un barbero solo puede registrar sus propias ventas.';
  end if;

  -- Doble toque: la venta ya existe.
  select s.id into v_id from public.sales s where s.business_id = p_business and s.idempotency_key = p_idempotency_key;
  if v_id is not null then return v_id; end if;

  if coalesce(p_tip, 0) < 0 or coalesce(p_tip, 0) > 10000000 then raise exception 'La propina no es válida.'; end if;

  p_items := coalesce(p_items, '[]'::jsonb);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 20 then raise exception 'La lista de ítems no es válida.'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'kind', s.kind, 'price', s.default_price, 'qty', i.qty)
                            order by case s.kind when 'SERVICIO' then 1 when 'ADICIONAL' then 2 else 3 end, i.n), '[]'::jsonb)
    into v_lines
    from (select (e.value->>'id')::uuid as id, coalesce((e.value->>'qty')::integer, 1) as qty, e.ordinality as n
            from jsonb_array_elements(p_items) with ordinality e) i
    join public.services s on s.id = i.id and s.business_id = p_business and s.active
   where i.qty between 1 and 50;
  if jsonb_array_length(v_lines) <> jsonb_array_length(p_items) then
    raise exception 'Algún ítem ya no está disponible. Volvé a elegirlo.';
  end if;
  if (select count(distinct x->>'id') from jsonb_array_elements(v_lines) x) <> jsonb_array_length(v_lines) then
    raise exception 'Hay un ítem repetido: usá la cantidad.';
  end if;

  select coalesce(sum((x->>'price')::bigint * (x->>'qty')::integer) filter (where x->>'kind' <> 'PRODUCTO'), 0),
         coalesce(sum((x->>'price')::bigint * (x->>'qty')::integer) filter (where x->>'kind' = 'PRODUCTO'), 0)
    into v_list_serv, v_list_prod from jsonb_array_elements(v_lines) x;

  if coalesce(p_amount, v_list_serv + v_list_prod) < 1 or coalesce(p_amount, v_list_serv + v_list_prod) > 100000000 then
    raise exception 'El monto debe ser un número entero de pesos mayor a 0.';
  end if;
  v_total := coalesce(p_amount, v_list_serv + v_list_prod);

  -- Un descuento sale primero de los servicios; un extra se suma a los servicios. Sin ítems, todo es servicio.
  v_prod := case when v_list_prod = 0 then 0 when v_list_serv = 0 then v_total else least(v_list_prod, v_total) end;
  v_serv := v_total - v_prod;

  select b.product_commission_bps into v_pbps from public.businesses b where b.id = p_business;
  if v_seller.commission_configured then
    v_model := v_seller.commission_model;
    v_bps := v_seller.commission_bps;
  elsif v_seller.role = 'BARBER' then
    raise exception 'Falta configurar la comisión de este barbero (lo hace el dueño).';
  else
    v_model := 'PERCENT'; v_bps := 0; v_pbps := 0;
  end if;

  v_barber_serv := case v_model
    when 'PERCENT'    then round(v_serv::numeric * v_bps / 10000)::integer
    when 'CHAIR_RENT' then v_serv
    when 'SALARY'     then 0
  end;
  v_barber_prod := round(v_prod::numeric * v_pbps / 10000)::integer;

  select (x->>'id')::uuid into v_main from jsonb_array_elements(v_lines) x where x->>'kind' = 'SERVICIO' limit 1;
  select string_agg((x->>'name') || case when (x->>'qty')::integer > 1 then ' ×' || (x->>'qty') else '' end, ' + ')
    into v_names from jsonb_array_elements(v_lines) x;

  insert into public.sales (
    business_id, barber_membership_id, barber_user_id, service_id, service_name, amount,
    payment_method, sold_at, note, commission_model, commission_bps, barber_amount,
    local_amount, created_by, idempotency_key, client_id, tip
  ) values (
    p_business, v_seller.id, v_seller.user_id, v_main, v_names, v_total,
    p_payment, now(), nullif(btrim(p_note), ''), v_model, v_bps, v_barber_serv + v_barber_prod,
    v_total - v_barber_serv - v_barber_prod, auth.uid(), p_idempotency_key, p_client, coalesce(p_tip, 0)
  ) returning id into v_id;

  if p_client is not null and not exists (select 1 from public.clients c where c.id = p_client and c.business_id = p_business) then
    raise exception 'El cliente no existe.';
  end if;

  -- Reparto proporcional entre renglones; el último de cada grupo se lleva el resto.
  for r in
    select x->>'id' as id, x->>'name' as name, x->>'kind' as kind, (x->>'qty')::integer as qty, (x->>'price')::integer as price,
           x->>'kind' = 'PRODUCTO' as es_prod,
           row_number() over (partition by x->>'kind' = 'PRODUCTO') as n,
           count(*) over (partition by x->>'kind' = 'PRODUCTO') as total_grupo
      from jsonb_array_elements(v_lines) x
  loop
    if r.es_prod then
      v_part := case when r.n = r.total_grupo then v_prod - v_used_p else floor(v_prod::numeric * r.price * r.qty / v_list_prod)::integer end;
      v_local := case when r.n = r.total_grupo then (v_prod - v_barber_prod) - v_loc_p else floor((v_prod - v_barber_prod)::numeric * r.price * r.qty / v_list_prod)::integer end;
      v_used_p := v_used_p + v_part; v_loc_p := v_loc_p + v_local;
    else
      v_part := case when r.n = r.total_grupo then v_serv - v_used_s else floor(v_serv::numeric * r.price * r.qty / v_list_serv)::integer end;
      v_local := case when r.n = r.total_grupo then (v_serv - v_barber_serv) - v_loc_s else floor((v_serv - v_barber_serv)::numeric * r.price * r.qty / v_list_serv)::integer end;
      v_used_s := v_used_s + v_part; v_loc_s := v_loc_s + v_local;
    end if;
    insert into public.sale_items (sale_id, business_id, item_id, name, kind, quantity, unit_price, amount, local_amount)
    values (v_id, p_business, r.id::uuid, r.name, r.kind, r.qty, r.price, v_part, greatest(v_local, 0));
  end loop;

  if p_appointment is not null then
    update public.appointments set status = 'PAID', sale_id = v_id, status_changed_at = now() where id = p_appointment;
  end if;
  return v_id;
end $$;
revoke all on function public.register_ticket(uuid, uuid, public.payment_method, uuid, jsonb, integer, text, uuid, uuid, integer) from public, anon;
grant execute on function public.register_ticket(uuid, uuid, public.payment_method, uuid, jsonb, integer, text, uuid, uuid, integer) to authenticated;

-- Propinas por persona. Corre con los permisos de quien llama: un barbero solo ve las suyas.
create function public.resumen_propinas(p_business uuid, p_desde timestamptz, p_hasta timestamptz)
returns table (barber_membership_id uuid, cantidad bigint, total bigint)
language sql stable security invoker set search_path = '' as $$
  select s.barber_membership_id, count(*), sum(s.tip)::bigint from public.sales s
   where s.business_id = p_business and s.status = 'VALID' and s.tip > 0 and s.sold_at >= p_desde and s.sold_at < p_hasta
   group by s.barber_membership_id;
$$;
revoke all on function public.resumen_propinas(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.resumen_propinas(uuid, timestamptz, timestamptz) to authenticated;

-- Las ventas y gastos siguen sin poder editarse, salvo desde las funciones de corrección del dueño
-- (cada cambio queda en el historial).
create or replace function private.sales_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Las ventas no se pueden borrar. Anulá la venta con cancel_sale.';
  end if;
  if current_setting('app.correccion', true) is distinct from 'on' and (new.id, new.business_id, new.barber_membership_id, new.barber_user_id, new.service_id,
      new.service_name, new.amount, new.payment_method, new.sold_at, new.note,
      new.commission_model, new.commission_bps, new.barber_amount, new.local_amount,
      new.created_by, new.created_at, new.idempotency_key)
     is distinct from
     (old.id, old.business_id, old.barber_membership_id, old.barber_user_id, old.service_id,
      old.service_name, old.amount, old.payment_method, old.sold_at, old.note,
      old.commission_model, old.commission_bps, old.barber_amount, old.local_amount,
      old.created_by, old.created_at, old.idempotency_key) then
    raise exception 'Una venta registrada no se puede modificar. Anulala y registrá una nueva.';
  end if;
  if old.status = 'CANCELED' and new.status <> 'CANCELED' then
    raise exception 'Una venta anulada no se puede reactivar.';
  end if;
  return new;
end $$;

create or replace function private.expenses_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Los gastos no se pueden borrar. Anulá el gasto con cancel_expense.';
  end if;
  if current_setting('app.correccion', true) is distinct from 'on' and (new.id, new.business_id, new.category, new.description, new.amount, new.spent_at,
      new.created_by, new.created_at, new.idempotency_key)
     is distinct from
     (old.id, old.business_id, old.category, old.description, old.amount, old.spent_at,
      old.created_by, old.created_at, old.idempotency_key) then
    raise exception 'Un gasto registrado no se puede modificar. Anulalo y cargá uno nuevo.';
  end if;
  if old.status = 'CANCELED' and new.status <> 'CANCELED' then
    raise exception 'Un gasto anulado no se puede reactivar.';
  end if;
  return new;
end $$;

create function public.edit_sale(p_sale uuid, p_amount integer, p_payment public.payment_method, p_tip integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.sales%rowtype; v_barber integer;
begin
  select * into v from public.sales where id = p_sale for update;
  if not found or not private.has_role(v.business_id, array['OWNER']::public.business_role[]) then
    raise exception 'Solo el dueño puede cambiar una venta.';
  end if;
  if v.status <> 'VALID' then raise exception 'La venta está anulada.'; end if;
  if p_amount is null or p_amount < 1 or p_amount > 100000000 or p_tip is null or p_tip < 0 or p_tip > 10000000 or p_payment is null then
    raise exception 'Revisá el monto, la propina y el medio de pago.';
  end if;
  -- El reparto mantiene la misma proporción que tenía la venta.
  v_barber := round(v.barber_amount::numeric * p_amount / v.amount)::integer;
  perform set_config('app.correccion', 'on', true);
  update public.sales set amount = p_amount, barber_amount = v_barber, local_amount = p_amount - v_barber,
         payment_method = p_payment, tip = p_tip where id = p_sale;
  perform set_config('app.correccion', 'off', true);
  -- Renglones: proporcionales, y el último se lleva el redondeo.
  with r as (
    select id, floor(amount::numeric * p_amount / v.amount)::integer as a,
           floor(local_amount::numeric * p_amount / v.amount)::integer as l,
           row_number() over (order by amount, id) as n, count(*) over () as total
      from public.sale_items where sale_id = p_sale
  ), s as (select coalesce(sum(a) filter (where n < total), 0) as a, coalesce(sum(l) filter (where n < total), 0) as l from r)
  update public.sale_items i
     set amount = case when r.n = r.total then p_amount - s.a else r.a end,
         local_amount = case when r.n = r.total then greatest(p_amount - v_barber - s.l, 0) else r.l end
    from r, s where i.id = r.id;
end $$;

create function public.edit_expense(p_expense uuid, p_amount integer, p_category text, p_description text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.expenses%rowtype;
begin
  select * into v from public.expenses where id = p_expense for update;
  if not found or not private.has_role(v.business_id, array['OWNER']::public.business_role[]) then
    raise exception 'Solo el dueño puede cambiar un gasto.';
  end if;
  if v.status <> 'VALID' then raise exception 'El gasto está anulado.'; end if;
  if p_amount is null or p_amount < 1 or p_amount > 100000000
     or p_category is null or p_category not in ('ALQUILER','SERVICIOS','INSUMOS','SUELDOS','IMPUESTOS','OTROS') then
    raise exception 'Revisá el monto y la categoría.';
  end if;
  perform set_config('app.correccion', 'on', true);
  update public.expenses set amount = p_amount, category = p_category, description = nullif(btrim(p_description), '') where id = p_expense;
  perform set_config('app.correccion', 'off', true);
end $$;
revoke all on function public.edit_sale(uuid, integer, public.payment_method, integer), public.edit_expense(uuid, integer, text, text) from public, anon;
grant execute on function public.edit_sale(uuid, integer, public.payment_method, integer), public.edit_expense(uuid, integer, text, text) to authenticated;

-- El dueño puede anular cualquier venta, aunque ya esté liquidada (lo pagado no se recalcula).
create or replace function public.cancel_sale(p_sale uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_sale public.sales%rowtype;
begin
  select * into v_sale from public.sales where id = p_sale;
  if not found or not private.has_role(v_sale.business_id, array['OWNER']::public.business_role[]) then
    raise exception 'Solo el dueño puede anular ventas.';
  end if;
  if v_sale.status = 'CANCELED' then raise exception 'La venta ya estaba anulada.'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'Indicá el motivo de la anulación.';
  end if;
  update public.sales
     set status = 'CANCELED', canceled_at = now(), canceled_by = auth.uid(), cancel_reason = btrim(p_reason)
   where id = p_sale;
end $$;
