-- Applied live 2026-11-28. A player who lost his place (the invite link was opened in another window or browser
-- first, so the place was given there) takes it again: the token of seat 2..players. The game is among friends,
-- whoever has the link may play.
create or replace function public.dots_seat(p_id uuid, p_seat int)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare g record; t text;
begin
  select * into g from dots_games where id = p_id for update;
  if g.id is null then raise exception 'Гру не знайдено'; end if;
  if p_seat < 2 or p_seat > coalesce(g.players, 2) then raise exception 'Немає такого місця'; end if;
  t := case p_seat when 2 then g.p2_token when 3 then g.p3_token else g.p4_token end;
  if t is null then
    t := encode(gen_random_bytes(16), 'hex');
    if p_seat = 2 then update dots_games set p2_token = t, updated_at = now() where id = p_id;
    elsif p_seat = 3 then update dots_games set p3_token = t, updated_at = now() where id = p_id;
    else update dots_games set p4_token = t, updated_at = now() where id = p_id; end if;
  end if;
  return jsonb_build_object('id', p_id, 'token', t, 'player', p_seat);
end $$;
revoke all on function public.dots_seat(uuid, int) from public;
grant execute on function public.dots_seat(uuid, int) to anon, authenticated;
