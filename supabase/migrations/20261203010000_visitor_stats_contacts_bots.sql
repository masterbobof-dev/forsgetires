-- Статистика відвідувачів: 1) без роботів — дата-центри за кордоном (сервери Google, Amazon, Microsoft…),
-- «комп'ютери на Linux» з-за кордону і сеанси, що відкрили сотні сторінок; 2) хто натиснув телефон / Viber / Telegram.
do $$
declare d text := pg_get_functiondef('public.visitor_stats(int)'::regprocedure);
begin
  d := replace(d,
    $a$with ev as (select * from analytics_events where created_at >= since and not (coalesce(browser_name, '') = 'Other' and coalesce(os_name, '') = 'Unknown OS')),$a$,
    $a$with busy as (select session_id from analytics_events where created_at >= since group by 1 having count(*) > 300),
  ev as (select * from analytics_events a where created_at >= since and not (coalesce(browser_name, '') = 'Other' and coalesce(os_name, '') = 'Unknown OS')
    and not (coalesce(country, '') not in ('Україна', 'Ukraine', 'UA') and (coalesce(os_name, '') in ('Linux', 'Unknown OS')
      or city in ('Council Bluffs', 'Ashburn', 'Boydton', 'The Dalles', 'Moncks Corner', 'Lenoir', 'Mountain View', 'San Jose', 'Pryor', 'Quincy', 'Boardman', 'Des Moines')))
    and not exists (select 1 from busy b where b.session_id = a.session_id)),$a$);
  d := replace(d,
    $a$'searches', count(*) filter (where event_type = 'search')) from ev),$a$,
    $a$'searches', count(*) filter (where event_type = 'search'),
        'contacts', count(distinct session_id) filter (where event_type = 'contact')) from ev),
    'contacts', (select coalesce(jsonb_agg(jsonb_build_object('name', k, 'n', n) order by n desc), '[]') from (select coalesce(item_name, '?') k, count(distinct session_id) n from ev where event_type = 'contact' group by 1 order by 2 desc limit 10) x),
    'contact_from', (select coalesce(jsonb_agg(jsonb_build_object('name', k, 'n', n, 'id', item_id) order by n desc), '[]') from (select coalesce(max(t.title), max(ev.path_name)) k, count(distinct ev.session_id) n, ev.item_id from ev left join tyres t on t.id::text = ev.item_id where ev.event_type = 'contact' group by ev.item_id, case when ev.item_id is null then ev.path_name end order by 2 desc limit 15) x),$a$);
  if position('busy as' in d) = 0 or position($a$'contacts', count(distinct$a$ in d) = 0 then raise exception 'visitor_stats: the parts to change were not found'; end if;
  execute d;
end $$;
