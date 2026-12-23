-- Adicionales y productos, ticket de venta con varios ítems, medios de pago por barbería y link propio automático.
-- Se aplica una sola vez en el SQL Editor. No borra ni modifica ventas ya registradas.

-- 1. Catálogo en tres listas: servicios, adicionales y productos.
alter table public.services
  add column kind text not null default 'SERVICIO' check (kind in ('SERVICIO', 'ADICIONAL', 'PRODUCTO'));
grant insert (kind), update (kind) on public.services to authenticated;
drop index if exists public.services_business_name_active_uidx;
create unique index services_business_name_active_uidx on public.services (business_id, kind, name) where active;

-- 2. Medios de pago aceptados y comisión por productos (0 = el producto queda entero para el local).
alter table public.businesses
  add column payment_methods public.payment_method[] not null
    default array['EFECTIVO','TRANSFERENCIA','DEBITO','CREDITO','MERCADO_PAGO']::public.payment_method[]
    check (cardinality(payment_methods) >= 1),
  add column product_commission_bps integer not null default 0 check (product_commission_bps between 0 and 10000);

create function public.set_sale_settings(p_business uuid, p_methods public.payment_method[], p_product_bps integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_role(p_business, array['OWNER']::public.business_role[]) then
    raise exception 'Solo el dueño puede cambiar los medios de pago y la comisión de productos.';
  end if;
  if p_methods is null or cardinality(p_methods) = 0 then raise exception 'Dejá al menos un medio de pago.'; end if;
  if p_product_bps is null or p_product_bps < 0 or p_product_bps > 10000 then raise exception 'La comisión va de 0 a 100 por ciento.'; end if;
  update public.businesses
     set payment_methods = (select array_agg(distinct m order by m) from unnest(p_methods) m),
         product_commission_bps = p_product_bps
   where id = p_business;
end $$;
revoke all on function public.set_sale_settings(uuid, public.payment_method[], integer) from public, anon;
grant execute on function public.set_sale_settings(uuid, public.payment_method[], integer) to authenticated;

-- La base no acepta un medio apagado ni un producto cargado como si fuera un servicio
-- (por ejemplo desde una app abierta con la versión anterior).
create function private.sales_check_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.businesses b where b.id = new.business_id and not new.payment_method = any (b.payment_methods)) then
    raise exception 'Esta barbería no acepta ese medio de pago.';
  end if;
  if new.service_id is not null and exists (select 1 from public.services s where s.id = new.service_id and s.kind = 'PRODUCTO') then
    raise exception 'Actualizá la app (cerrala y volvé a abrirla) para vender productos.';
  end if;
  return new;
end $$;
create trigger sales_check_settings before insert on public.sales
for each row execute function private.sales_check_settings();

-- 3. Detalle de cada venta. amount y local_amount de los renglones suman exactamente los de la venta.
create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete restrict,
  item_id uuid not null references public.services(id) on delete restrict,
  name text not null,
  kind text not null,
  quantity integer not null check (quantity between 1 and 50),
  unit_price integer not null check (unit_price > 0),
  amount integer not null check (amount >= 0),
  local_amount integer not null check (local_amount >= 0)
);
create index sale_items_sale_idx on public.sale_items (sale_id);
alter table public.sale_items enable row level security;
alter table public.sale_items force row level security;
revoke all on public.sale_items from anon, authenticated;
grant select on public.sale_items to authenticated;
-- Se ve el renglón solo si se puede ver la venta (las reglas de sales se aplican en la subconsulta).
create policy sale_items_select on public.sale_items for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id));

-- 4. Registrar una venta con varios ítems. Los precios salen del catálogo; p_amount es el total
--    cobrado si la persona lo cambió (descuento o extra) o el monto a mano si no hay ítems.
create function public.register_ticket(
  p_business uuid,
  p_barber_membership uuid,
  p_payment public.payment_method,
  p_idempotency_key uuid,
  p_items jsonb default '[]',
  p_amount integer default null,
  p_note text default null,
  p_client uuid default null,
  p_appointment uuid default null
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
    local_amount, created_by, idempotency_key, client_id
  ) values (
    p_business, v_seller.id, v_seller.user_id, v_main, v_names, v_total,
    p_payment, now(), nullif(btrim(p_note), ''), v_model, v_bps, v_barber_serv + v_barber_prod,
    v_total - v_barber_serv - v_barber_prod, auth.uid(), p_idempotency_key, p_client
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
revoke all on function public.register_ticket(uuid, uuid, public.payment_method, uuid, jsonb, integer, text, uuid, uuid) from public, anon;
grant execute on function public.register_ticket(uuid, uuid, public.payment_method, uuid, jsonb, integer, text, uuid, uuid) to authenticated;

-- 5. Los reportes por servicio cuentan cada ítem por separado (las ventas viejas siguen igual).
create or replace function public.resumen_por_servicio(p_business uuid, p_desde timestamptz, p_hasta timestamptz)
returns table (service_name text, cantidad bigint, vendido bigint)
language sql stable security invoker set search_path = '' as $$
  select coalesce(i.name, s.service_name, 'Sin servicio'), sum(coalesce(i.quantity, 1))::bigint, sum(coalesce(i.amount, s.amount))::bigint
    from public.sales s left join public.sale_items i on i.sale_id = s.id
   where s.business_id = p_business and s.status = 'VALID' and s.sold_at >= p_desde and s.sold_at < p_hasta
   group by 1 order by 3 desc;
$$;
create or replace function public.rentabilidad_servicios(p_business uuid, p_desde timestamptz, p_hasta timestamptz)
returns table (service_name text, cantidad bigint, vendido bigint, para_local bigint)
language sql stable security invoker set search_path = '' as $$
  select coalesce(i.name, s.service_name, 'Sin servicio'), sum(coalesce(i.quantity, 1))::bigint,
         sum(coalesce(i.amount, s.amount))::bigint, sum(coalesce(i.local_amount, s.local_amount))::bigint
    from public.sales s left join public.sale_items i on i.sale_id = s.id
   where s.business_id = p_business and s.status = 'VALID' and s.sold_at >= p_desde and s.sold_at < p_hasta
   group by 1 order by 4 desc;
$$;

-- 6. Toda barbería tiene su link propio (/b/<nombre>): sin eso la app instalada salía con el ícono genérico.
create function private.slug_libre(p_name text, p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_base text; v text; n integer := 1;
begin
  v_base := btrim(left(btrim(regexp_replace(translate(lower(p_name), 'áàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuunc'), '[^a-z0-9]+', '-', 'g'), '-'), 26), '-');
  if char_length(v_base) < 3 then v_base := 'barberia'; end if;
  v := v_base;
  while v = any (array['app','api','admin','b','login','ingresar','www','static','assets','icons','sw','manifest','soporte','ayuda'])
     or exists (select 1 from public.businesses b where b.slug = v and b.id <> p_id) loop
    n := n + 1; v := v_base || '-' || n;
  end loop;
  return v;
end $$;

create function private.businesses_slug()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.slug is null then new.slug := private.slug_libre(new.name, new.id); end if;
  return new;
end $$;
create trigger businesses_slug before insert or update of slug on public.businesses
for each row execute function private.businesses_slug();

do $$ declare b record; begin
  for b in select id, name from public.businesses where slug is null order by created_at loop
    update public.businesses set slug = private.slug_libre(b.name, b.id) where id = b.id;
  end loop;
end $$;
