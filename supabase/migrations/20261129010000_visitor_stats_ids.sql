-- Статистика: у списках «що дивляться / кладуть у кошик / в обране / замовляють» — ще й номер товару,
-- щоб з адмінки можна було одним натиском відкрити цей товар у розділі «Товари».
do $$
declare d text := pg_get_functiondef('public.visitor_stats(int)'::regprocedure);
begin
  d := replace(d,
    $a$(select max(item_name) k, count(*) n from ev where event_type = 'view_item' and item_name is not null group by item_id order by 2 desc limit 15) x)$a$,
    $a$(select max(item_name) k, count(*) n, item_id from ev where event_type = 'view_item' and item_name is not null group by item_id order by 2 desc limit 15) x)$a$);
  d := replace(d,
    $a$(select max(item_name) k, count(*) n from ev where event_type = 'add_to_cart' and item_name is not null group by item_id order by 2 desc limit 15) x)$a$,
    $a$(select max(item_name) k, count(*) n, item_id from ev where event_type = 'add_to_cart' and item_name is not null group by item_id order by 2 desc limit 15) x)$a$);
  d := replace(d,
    $a$(select max(item_name) k, count(*) n from ev where event_type = 'add_to_wishlist' and item_name is not null group by item_id order by 2 desc limit 10) x)$a$,
    $a$(select max(item_name) k, count(*) n, item_id from ev where event_type = 'add_to_wishlist' and item_name is not null group by item_id order by 2 desc limit 10) x)$a$);
  d := replace(d,
    $a$(select coalesce(i->>'title', i->>'name') k, sum(coalesce((i->>'quantity')::numeric, 1)) n from o, jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) i where coalesce(i->>'title', i->>'name') is not null group by 1 order by 2 desc limit 15) x)$a$,
    $a$(select coalesce(i->>'title', i->>'name') k, sum(coalesce((i->>'quantity')::numeric, 1)) n, max(i->>'id') item_id from o, jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) i where coalesce(i->>'title', i->>'name') is not null group by 1 order by 2 desc limit 15) x)$a$);
  -- the rows of these four lists carry the id
  d := regexp_replace(d,
    $r$'(viewed|carted|wished|ordered)', \(select coalesce\(jsonb_agg\(jsonb_build_object\('name', k, 'n', n\) order by n desc\)$r$,
    $r$'\1', (select coalesce(jsonb_agg(jsonb_build_object('name', k, 'n', n, 'id', item_id) order by n desc)$r$, 'g');
  if position($a$'id', item_id$a$ in d) = 0 or position('count(*) n, item_id' in d) = 0 then raise exception 'visitor_stats: the parts to change were not found'; end if;
  execute d;
end $$;
