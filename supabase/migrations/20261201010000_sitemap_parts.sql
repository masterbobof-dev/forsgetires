-- Карта сайта: скільки частин по 5000 товарів і коли в кожній щось змінилось — одним швидким запитом
create or replace function public.sitemap_parts(p_per int default 5000)
returns table(part int, lastmod timestamptz, n int)
language sql stable security definer set search_path = public as $$
  select ((rn - 1) / p_per + 1)::int part, max(coalesce(updated_at, created_at)) lastmod, count(*)::int n
  from (select id, updated_at, created_at, row_number() over (order by id) rn
        from tyres where in_stock is not false and hidden_on_site is not true) x
  group by 1 order by 1
$$;
revoke all on function public.sitemap_parts(int) from public;
grant execute on function public.sitemap_parts(int) to anon, authenticated;
