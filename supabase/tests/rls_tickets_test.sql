\set ON_ERROR_STOP on
create or replace function pg_temp.esperar(d text, ok boolean) returns void language plpgsql as
$$ begin if ok then raise notice 'OK %', d; else raise exception 'FALLO %', d; end if; end $$;
create or replace function pg_temp.falla(q text) returns boolean language plpgsql as
$$ begin execute q; return false; exception when others then return true; end $$;

insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
insert into public.businesses(id, name) values ('10000000-0000-0000-0000-000000000001', 'Barbería Ñandú'), ('10000000-0000-0000-0000-000000000002', 'Barbería Ñandú');
insert into public.memberships(id, business_id, user_id, role, display_name, commission_bps, commission_configured) values
 ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'OWNER', 'Dueño', 0, false),
 ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'BARBER', 'Barbero', 5000, true);
insert into public.services(id, business_id, name, default_price, kind) values
 ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Corte', 10000, 'SERVICIO'),
 ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Claritos', 5000, 'ADICIONAL'),
 ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Cera', 4000, 'PRODUCTO');

select pg_temp.esperar('Slug automático y sin repetir',
  (select array_agg(slug order by slug) from public.businesses) = array['barberia-nandu','barberia-nandu-2']);

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select public.register_ticket('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'EFECTIVO',
  '40000000-0000-0000-0000-000000000001',
  '[{"id":"30000000-0000-0000-0000-000000000001"},{"id":"30000000-0000-0000-0000-000000000002"},{"id":"30000000-0000-0000-0000-000000000003","qty":2}]');
select pg_temp.esperar('Total del catálogo; producto entero al local',
  (select (amount, barber_amount, local_amount) = (23000, 7500, 15500) and service_name = 'Corte + Claritos + Cera ×2' from public.sales));
select pg_temp.esperar('Los renglones suman la venta',
  (select sum(amount) = 23000 and sum(local_amount) = 15500 and count(*) = 3 from public.sale_items));
select public.register_ticket('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'EFECTIVO',
  '40000000-0000-0000-0000-000000000001', '[{"id":"30000000-0000-0000-0000-000000000001"}]');
select pg_temp.esperar('Doble toque no duplica', (select count(*) = 1 from public.sales));
select public.register_ticket('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'EFECTIVO',
  '40000000-0000-0000-0000-000000000002', '[{"id":"30000000-0000-0000-0000-000000000001"},{"id":"30000000-0000-0000-0000-000000000003"}]', 12000);
select pg_temp.esperar('Descuento sale del servicio',
  (select (amount, barber_amount) = (12000, 4000) from public.sales where idempotency_key = '40000000-0000-0000-0000-000000000002'));
select pg_temp.esperar('Reporte por ítem',
  (select cantidad = 3 and vendido = 12000 from public.resumen_por_servicio('10000000-0000-0000-0000-000000000001', now() - interval '1 day', now() + interval '1 day') where service_name = 'Cera'));
select pg_temp.esperar('Un producto no entra por la función vieja', pg_temp.falla($q$select public.register_sale('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',4000,'EFECTIVO',gen_random_uuid(),'30000000-0000-0000-0000-000000000003')$q$));
select pg_temp.esperar('El barbero no cambia la configuración', pg_temp.falla($q$select public.set_sale_settings('10000000-0000-0000-0000-000000000001', array['EFECTIVO']::public.payment_method[], 0)$q$));

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select public.set_sale_settings('10000000-0000-0000-0000-000000000001', array['EFECTIVO','MERCADO_PAGO']::public.payment_method[], 1000);
select pg_temp.esperar('Medio apagado se rechaza', pg_temp.falla($q$select public.register_ticket('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','CREDITO',gen_random_uuid(),'[]',5000)$q$));
select public.register_ticket('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'MERCADO_PAGO',
  '40000000-0000-0000-0000-000000000003', '[{"id":"30000000-0000-0000-0000-000000000003"}]');
select pg_temp.esperar('Comisión por producto configurable',
  (select (amount, barber_amount) = (4000, 400) from public.sales where idempotency_key = '40000000-0000-0000-0000-000000000003'));
select public.register_ticket('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'EFECTIVO',
  '40000000-0000-0000-0000-000000000009', '[{"id":"30000000-0000-0000-0000-000000000001"},{"id":"30000000-0000-0000-0000-000000000002"}]', p_tip => 2000);
select pg_temp.esperar('La propina no entra en la venta ni en la comisión',
  (select (amount, barber_amount, tip) = (15000, 7500, 2000) from public.sales where idempotency_key = '40000000-0000-0000-0000-000000000009'));
select pg_temp.esperar('Resumen de propinas', (select total = 2000 from public.resumen_propinas('10000000-0000-0000-0000-000000000001', now() - interval '1 day', now() + interval '1 day')));
select public.edit_sale((select id from public.sales where idempotency_key = '40000000-0000-0000-0000-000000000009'), 12000, 'EFECTIVO', 500);
select pg_temp.esperar('El dueño corrige montos y el reparto sigue en proporción',
  (select (amount, barber_amount, local_amount, tip) = (12000, 6000, 6000, 500) from public.sales where idempotency_key = '40000000-0000-0000-0000-000000000009'));
select pg_temp.esperar('Los renglones siguen sumando',
  (select sum(i.amount) = 12000 and sum(i.local_amount) = 6000 from public.sale_items i join public.sales s on s.id = i.sale_id where s.idempotency_key = '40000000-0000-0000-0000-000000000009'));
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select pg_temp.esperar('El barbero no puede cambiar montos', pg_temp.falla($q$select public.edit_sale((select id from public.sales limit 1), 1, 'EFECTIVO', 0)$q$));
