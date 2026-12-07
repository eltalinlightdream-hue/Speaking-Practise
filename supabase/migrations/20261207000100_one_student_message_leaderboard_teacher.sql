-- 1) Telegram message to ONE student: admin_message_recipients gets p_user.
--    (Old calls with only p_group_ids keep working: p_user defaults to null.)
-- 2) Leaderboard shows whose student it is: a new `teacher` column
--    (lesson_groups.teacher of the student's group; null for old groups / no group).
-- Both functions change their signature or result, so they are dropped and made again.

drop function if exists public.admin_message_recipients(uuid[]);

create or replace function public.admin_message_recipients(p_group_ids uuid[] default null, p_user uuid default null)
returns table (user_id uuid, telegram_id bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return query
  select r.id, r.tg
  from (
    select p.id, private.telegram_id_of(p.id) as tg
    from public.profiles p
    where p.role = 'student'
      and (p_user is null or p.id = p_user)
      and (p_user is not null or p_group_ids is null or p.lesson_group_id = any (p_group_ids))
  ) r
  where r.tg is not null;
end;
$$;

revoke all on function public.admin_message_recipients(uuid[], uuid) from public, anon;
grant execute on function public.admin_message_recipients(uuid[], uuid) to authenticated;

drop function if exists public.leaderboard(text, integer);

create or replace function public.leaderboard(p_period text default 'day', p_limit integer default 20)
returns table (place bigint, display_name text, seconds bigint, is_me boolean, teacher text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Tashkent')::date;
  v_from date;
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
begin
  if (select auth.uid()) is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_period = 'day' then
    v_from := v_today;
  elsif p_period = 'week' then
    v_from := date_trunc('week', v_today)::date; -- Monday
  else
    raise exception 'invalid period' using errcode = '22023';
  end if;

  return query
  with totals as (
    select s.user_id, sum(s.duration_seconds)::bigint as secs
    from public.practice_sessions s
    join public.profiles p on p.id = s.user_id
    where s.day_tashkent between v_from and v_today
      and p.role = 'student'
    group by s.user_id
    having sum(s.duration_seconds) >= 60
  ),
  ranked as (
    select t.user_id, t.secs,
      rank() over (order by t.secs desc) as place,
      row_number() over (order by t.secs desc, t.user_id) as rn
    from totals t
  )
  select
    r.place,
    nullif(btrim(
      split_part(btrim(p.full_name), ' ', 1) || ' ' ||
      case when split_part(btrim(p.full_name), ' ', 2) <> ''
        then left(split_part(btrim(p.full_name), ' ', 2), 1) || '.'
        else '' end
    ), '') as display_name,
    r.secs as seconds,
    r.user_id = (select auth.uid()) as is_me,
    g.teacher
  from ranked r
  join public.profiles p on p.id = r.user_id
  left join public.lesson_groups g on g.id = p.lesson_group_id
  where r.rn <= v_limit or r.user_id = (select auth.uid())
  order by r.rn;
end;
$$;

revoke all on function public.leaderboard(text, integer) from public, anon;
grant execute on function public.leaderboard(text, integer) to authenticated;
