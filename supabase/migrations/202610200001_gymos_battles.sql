create or replace function public.is_challenge_participant(p_challenge_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.challenge_participants cp
    where cp.challenge_id = p_challenge_id
      and cp.user_id = auth.uid()
      and cp.status <> 'rejected'
  );
$$;

create or replace function public.challenge_progress(p_challenge_id uuid)
returns table (participant_id uuid, username text, progress integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  challenge_row public.challenges%rowtype;
begin
  if auth.uid() is null or not exists (
    select 1 from public.challenge_participants cp
    where cp.challenge_id = p_challenge_id
      and cp.user_id = auth.uid()
      and cp.status <> 'rejected'
  ) then
    raise exception 'Not a participant in this challenge';
  end if;
  select * into challenge_row from public.challenges where id = p_challenge_id;
  if not found then
    raise exception 'Challenge not found';
  end if;

  return query
  select cp.user_id,
    p.username,
    case
      when cp.status <> 'accepted' then 0
      when challenge_row.kind = 'workouts' then least(100, round(
        (select count(*)::numeric from public.workouts w
         where w.user_id = cp.user_id and w.completed
           and w.workout_date >= challenge_row.starts_at and w.workout_date <= challenge_row.ends_at)
        / challenge_row.target_workouts * 100
      )::integer)
      else least(100, greatest(0, round((
        coalesce((select max(ws.weight_kg) from public.workouts w
          join public.workout_exercises we on we.workout_id = w.id
          join public.workout_sets ws on ws.workout_exercise_id = we.id
          where w.user_id = cp.user_id and w.completed
            and w.workout_date >= challenge_row.starts_at and w.workout_date <= challenge_row.ends_at
            and we.exercise_id = challenge_row.exercise_id), challenge_row.baseline_kg)
        - challenge_row.baseline_kg
      ) / (challenge_row.target_kg - challenge_row.baseline_kg) * 100)::integer))
    end
  from public.challenge_participants cp
  join public.profiles p on p.id = cp.user_id
  where cp.challenge_id = p_challenge_id
  order by 3 desc, p.username;
end;
$$;

create or replace function public.battle_leaderboard()
returns table (
  user_id uuid,
  username text,
  display_name text,
  battles_count integer,
  wins integer,
  ties integer,
  losses integer,
  points integer
)
language sql
stable
security definer
set search_path = public
as $$
  with visible_battles as (
    select c.id, c.kind, c.starts_at, c.ends_at, c.target_workouts,
      c.exercise_id, c.baseline_kg, c.target_kg
    from public.challenges c
    where c.status <> 'cancelled'
      and c.ends_at <= now()
      and exists (
        select 1 from public.challenge_participants me
        where me.challenge_id = c.id
          and me.user_id = auth.uid()
          and me.status = 'accepted'
      )
      and (
        select count(*) from public.challenge_participants accepted
        where accepted.challenge_id = c.id and accepted.status = 'accepted'
      ) = 2
  ),
  scores as (
    select c.id as challenge_id, cp.user_id, p.username, p.display_name,
      case
        when c.kind = 'workouts' then least(100, round(
          (select count(*)::numeric from public.workouts w
           where w.user_id = cp.user_id and w.completed
             and w.workout_date >= c.starts_at and w.workout_date <= c.ends_at)
          / c.target_workouts * 100
        )::integer)
        else least(100, greatest(0, round((
          coalesce((select max(ws.weight_kg) from public.workouts w
            join public.workout_exercises we on we.workout_id = w.id
            join public.workout_sets ws on ws.workout_exercise_id = we.id
            where w.user_id = cp.user_id and w.completed
              and w.workout_date >= c.starts_at and w.workout_date <= c.ends_at
              and we.exercise_id = c.exercise_id), c.baseline_kg)
          - c.baseline_kg
        ) / (c.target_kg - c.baseline_kg) * 100)::integer))
      end as score
    from visible_battles c
    join public.challenge_participants cp
      on cp.challenge_id = c.id and cp.status = 'accepted'
    join public.profiles p on p.id = cp.user_id
  ),
  results as (
    select a.user_id, a.username, a.display_name,
      case when a.score > b.score then 1 else 0 end as won,
      case when a.score = b.score then 1 else 0 end as tied,
      case when a.score < b.score then 1 else 0 end as lost,
      case when a.score > b.score then 3 when a.score = b.score then 1 else 0 end as points
    from scores a
    join scores b on b.challenge_id = a.challenge_id and b.user_id <> a.user_id
  )
  select r.user_id, r.username, r.display_name,
    count(*)::integer as battles_count,
    sum(r.won)::integer as wins,
    sum(r.tied)::integer as ties,
    sum(r.lost)::integer as losses,
    sum(r.points)::integer as points
  from results r
  group by r.user_id, r.username, r.display_name
  order by sum(r.points) desc, sum(r.won) desc, sum(r.tied) desc,
    count(*) desc, r.username;
$$;

create or replace function public.cancel_friend_challenge(p_challenge_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  update public.challenges
  set status = 'cancelled'
  where id = p_challenge_id
    and created_by = auth.uid()
    and status in ('pending', 'active')
    and ends_at > now();

  if not found then
    raise exception 'Challenge cannot be cancelled';
  end if;
end;
$$;

drop policy if exists "challenges_create_owner" on public.challenges;
drop policy if exists "challenges_update_creator" on public.challenges;
drop policy if exists "challenges_delete_creator" on public.challenges;
drop policy if exists "challenge_participants_leave" on public.challenge_participants;

revoke insert, update, delete on public.challenges from authenticated;
revoke insert, update, delete on public.challenge_participants from authenticated;
grant select on public.challenge_participants to authenticated;

revoke all on function public.battle_leaderboard() from public, anon;
revoke all on function public.cancel_friend_challenge(uuid) from public, anon;
grant execute on function public.battle_leaderboard() to authenticated;
grant execute on function public.cancel_friend_challenge(uuid) to authenticated;
