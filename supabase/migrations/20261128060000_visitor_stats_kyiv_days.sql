-- «Сьогодні» в статистиці = з півночі за Києвом (а не останні 24 години), «7 днів» = сьогодні і 6 повних днів до нього.
-- Так верхня картка «Відвідувачі (сьогодні)» і нижній блок рахують однаково.
do $$
declare d text := pg_get_functiondef('public.visitor_stats(int)'::regprocedure);
begin
  d := replace(d,
    'since timestamptz := now() - make_interval(days => greatest(1, least(p_days, 365)));',
    'since timestamptz := (date_trunc(''day'', now() at time zone ''Europe/Kyiv'') - make_interval(days => greatest(1, least(p_days, 365)) - 1)) at time zone ''Europe/Kyiv'';');
  if position('Europe/Kyiv'') - make_interval' in d) = 0 then raise exception 'visitor_stats: the line to change was not found'; end if;
  execute d;
end $$;
