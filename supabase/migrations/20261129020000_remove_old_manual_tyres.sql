-- Старі шини першої версії сайту «під замовлення» (постачальники «Артур» і старий прайс «Омеги», грудень 2025 – березень 2026):
-- їх уже немає. Лишаються товари з програми й пропозиції партнерів, що приходять через програму.
-- Копія — у private.tyres_removed_20261129 (на випадок, якщо щось треба буде повернути).
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.tyres_removed_20261129 as
  select * from public.tyres where supplier_id in (2, 11) and program_product_id is null and supplier_offer_id is null;
delete from public.tyres t
 where t.supplier_id in (2, 11) and t.program_product_id is null and t.supplier_offer_id is null
   and t.id in (select id from private.tyres_removed_20261129);
