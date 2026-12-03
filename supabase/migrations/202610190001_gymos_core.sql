create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username = lower(username) and username ~ '^[a-z0-9._]{3,30}$'),
  display_name text not null check (char_length(display_name) between 2 and 60),
  bio text not null default '' check (char_length(bio) <= 160),
  avatar_url text,
  is_private boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.exercises (
  id text primary key check (id ~ '^[a-z0-9_-]{2,50}$'),
  name_uk text not null,
  muscle_group text not null,
  bodyweight boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  workout_date timestamptz not null default now(),
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index workouts_user_date_idx on public.workouts(user_id, workout_date desc);
create index workouts_completed_date_idx on public.workouts(user_id, completed, workout_date desc);

create table public.workout_exercises (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null references public.workouts(id) on delete cascade,
  exercise_id text not null references public.exercises(id) on delete restrict,
  exercise_name text not null,
  bodyweight boolean not null default false,
  sort_order integer not null default 0 check (sort_order >= 0),
  created_at timestamptz not null default now(),
  unique (workout_id, sort_order)
);
create index workout_exercises_exercise_idx on public.workout_exercises(exercise_id);

create table public.workout_sets (
  id uuid primary key default gen_random_uuid(),
  workout_exercise_id uuid not null references public.workout_exercises(id) on delete cascade,
  set_number integer not null check (set_number between 1 and 30),
  weight_kg numeric(7,2) not null default 0 check (weight_kg between 0 and 1000),
  reps integer not null check (reps between 1 and 1000),
  rpe numeric(3,1) check (rpe between 1 and 10),
  created_at timestamptz not null default now(),
  unique (workout_exercise_id, set_number)
);
create index workout_sets_exercise_idx on public.workout_sets(workout_exercise_id, weight_kg desc);

create table public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (sender_id <> receiver_id)
);
create index friend_requests_receiver_idx on public.friend_requests(receiver_id, status, created_at desc);
create unique index friend_requests_one_pending_pair_idx
  on public.friend_requests (least(sender_id, receiver_id), greatest(sender_id, receiver_id))
  where status = 'pending';

create table public.friendships (
  user_low uuid not null references public.profiles(id) on delete cascade,
  user_high uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_low, user_high),
  check (user_low < user_high)
);
create index friendships_user_high_idx on public.friendships(user_high, user_low);

create table public.profile_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create unique index account_deletion_one_pending_idx on public.account_deletion_requests(user_id) where status = 'pending';

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('workouts', 'exercise')),
  title text not null check (char_length(title) between 3 and 80),
  description text not null default '' check (char_length(description) <= 280),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  target_workouts integer,
  exercise_id text references public.exercises(id) on delete restrict,
  baseline_kg numeric(7,2),
  target_kg numeric(7,2),
  status text not null default 'pending' check (status in ('pending', 'active', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '31 days'),
  check (
    (kind = 'workouts' and target_workouts is not null and target_workouts between 1 and 30 and exercise_id is null and baseline_kg is null and target_kg is null)
    or
    (kind = 'exercise' and target_workouts is null and exercise_id is not null and baseline_kg is not null and target_kg is not null and baseline_kg >= 0 and target_kg > baseline_kg)
  )
);
create index challenges_created_by_idx on public.challenges(created_by, created_at desc);
create index challenges_dates_idx on public.challenges(starts_at, ends_at, status);

create table public.challenge_participants (
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  invited_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (challenge_id, user_id)
);
create index challenge_participants_user_idx on public.challenge_participants(user_id, status, created_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();
create trigger workouts_set_updated_at before update on public.workouts
for each row execute function public.set_updated_at();
create trigger friend_requests_set_updated_at before update on public.friend_requests
for each row execute function public.set_updated_at();
create trigger challenges_set_updated_at before update on public.challenges
for each row execute function public.set_updated_at();

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  candidate text;
begin
  candidate := lower(regexp_replace(coalesce(new.raw_user_meta_data ->> 'username', ''), '[^a-z0-9._]', '', 'g'));
  if char_length(candidate) < 3 or char_length(candidate) > 30 or exists (select 1 from public.profiles where username = candidate) then
    candidate := 'athlete_' || substr(new.id::text, 1, 8);
  end if;
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    candidate,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), 'Атлет'), 60)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger auth_user_created_profile after insert on auth.users
for each row execute function public.create_profile_for_new_user();

create or replace function public.guard_accepted_challenge_rules()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (
    select 1 from public.challenge_participants
    where challenge_id = old.id and status = 'accepted'
  ) and row(old.created_by, old.kind, old.title, old.description, old.starts_at, old.ends_at, old.target_workouts, old.exercise_id, old.baseline_kg, old.target_kg)
    is distinct from row(new.created_by, new.kind, new.title, new.description, new.starts_at, new.ends_at, new.target_workouts, new.exercise_id, new.baseline_kg, new.target_kg) then
    raise exception 'Challenge rules are locked after acceptance';
  end if;
  return new;
end;
$$;
create trigger challenges_lock_rules before update on public.challenges
for each row execute function public.guard_accepted_challenge_rules();

create or replace function public.save_workout(workout_payload jsonb)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  saved_workout_id uuid;
  exercise_data jsonb;
  set_data jsonb;
  saved_exercise_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if coalesce(jsonb_typeof(workout_payload -> 'exercises'), 'null') <> 'array'
    or jsonb_array_length(coalesce(workout_payload -> 'exercises', '[]'::jsonb)) > 40 then
    raise exception 'Invalid workout exercises';
  end if;

  insert into public.workouts (id, user_id, title, workout_date, completed)
  values (
    (workout_payload ->> 'id')::uuid,
    auth.uid(),
    left(workout_payload ->> 'title', 100),
    (workout_payload ->> 'workout_date')::timestamptz,
    true
  )
  on conflict (id) do update
    set title = excluded.title,
        workout_date = excluded.workout_date,
        completed = true
    where public.workouts.user_id = auth.uid()
  returning id into saved_workout_id;

  if saved_workout_id is null then
    raise exception 'Workout is not owned by the current user';
  end if;

  delete from public.workout_exercises where workout_id = saved_workout_id;
  for exercise_data in select value from jsonb_array_elements(coalesce(workout_payload -> 'exercises', '[]'::jsonb))
  loop
    insert into public.workout_exercises (id, workout_id, exercise_id, exercise_name, bodyweight, sort_order)
    values (
      (exercise_data ->> 'id')::uuid,
      saved_workout_id,
      exercise_data ->> 'exercise_id',
      left(exercise_data ->> 'exercise_name', 100),
      coalesce((exercise_data ->> 'bodyweight')::boolean, false),
      coalesce((exercise_data ->> 'sort_order')::integer, 0)
    )
    returning id into saved_exercise_id;

    for set_data in select value from jsonb_array_elements(coalesce(exercise_data -> 'sets', '[]'::jsonb))
    loop
      insert into public.workout_sets (id, workout_exercise_id, set_number, weight_kg, reps, rpe)
      values (
        (set_data ->> 'id')::uuid,
        saved_exercise_id,
        (set_data ->> 'set_number')::integer,
        (set_data ->> 'weight_kg')::numeric,
        (set_data ->> 'reps')::integer,
        nullif(set_data ->> 'rpe', '')::numeric
      );
    end loop;
  end loop;
  return saved_workout_id;
end;
$$;

create or replace function public.accept_friend_request(request_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.friend_requests%rowtype;
  low_id uuid;
  high_id uuid;
begin
  select * into request_row
  from public.friend_requests
  where id = request_id and receiver_id = auth.uid() and status = 'pending'
  for update;
  if not found then
    raise exception 'Friend request is not available';
  end if;
  if exists (
    select 1 from public.profile_blocks b
    where (b.blocker_id = request_row.sender_id and b.blocked_id = request_row.receiver_id)
       or (b.blocker_id = request_row.receiver_id and b.blocked_id = request_row.sender_id)
  ) then
    raise exception 'Friend request is blocked';
  end if;
  low_id := least(request_row.sender_id, request_row.receiver_id);
  high_id := greatest(request_row.sender_id, request_row.receiver_id);
  insert into public.friendships (user_low, user_high) values (low_id, high_id) on conflict do nothing;
  update public.friend_requests set status = 'accepted' where id = request_row.id;
end;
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
    where cp.challenge_id = p_challenge_id and cp.user_id = auth.uid()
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

create or replace function public.friends_weekly_leaderboard()
returns table (user_id uuid, username text, display_name text, workouts_count integer)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  return query
  select p.id, p.username, p.display_name, count(w.id)::integer
  from public.profiles p
  left join public.workouts w on w.user_id = p.id and w.completed
    and w.workout_date >= date_trunc('week', now())
    and w.workout_date < date_trunc('week', now()) + interval '1 week'
  where p.id = auth.uid()
  group by p.id, p.username, p.display_name
  union all
  select p.id, p.username, p.display_name, count(w.id)::integer
  from public.friendships f
  join public.profiles p on p.id = case when f.user_low = auth.uid() then f.user_high else f.user_low end
  left join public.workouts w on w.user_id = p.id and w.completed
    and w.workout_date >= date_trunc('week', now())
    and w.workout_date < date_trunc('week', now()) + interval '1 week'
  where auth.uid() in (f.user_low, f.user_high)
    and not exists (
      select 1 from public.profile_blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = auth.uid())
    )
  group by p.id, p.username, p.display_name
  order by 4 desc, 2;
end;
$$;

create or replace function public.can_view_profile(profile_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select profile_user_id = auth.uid()
    or (
      not exists (
        select 1 from public.profile_blocks b
        where (b.blocker_id = profile_user_id and b.blocked_id = auth.uid())
          or (b.blocker_id = auth.uid() and b.blocked_id = profile_user_id)
      )
      and (
        exists (select 1 from public.profiles p where p.id = profile_user_id and p.is_private = false)
        or exists (
          select 1 from public.friendships f
          where (f.user_low = least(profile_user_id, auth.uid()) and f.user_high = greatest(profile_user_id, auth.uid()))
        )
      )
    );
$$;

create or replace function public.is_profile_blocked(profile_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is null or exists (
    select 1 from public.profile_blocks b
    where (b.blocker_id = auth.uid() and b.blocked_id = profile_user_id)
       or (b.blocker_id = profile_user_id and b.blocked_id = auth.uid())
  );
$$;

create or replace function public.public_profile_summary(profile_username text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  target public.profiles%rowtype;
  result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  select * into target from public.profiles p where p.username = lower(profile_username);
  if not found or not public.can_view_profile(target.id) then
    return null;
  end if;

  select jsonb_build_object(
    'profile', jsonb_build_object(
      'username', target.username,
      'displayName', target.display_name,
      'bio', target.bio,
      'avatarUrl', target.avatar_url
    ),
    'stats', jsonb_build_object(
      'workouts', (select count(*) from public.workouts w where w.user_id = target.id and w.completed),
      'thisWeek', (select count(*) from public.workouts w where w.user_id = target.id and w.completed
        and w.workout_date >= date_trunc('week', now())
        and w.workout_date < date_trunc('week', now()) + interval '1 week')
    ),
    'records', coalesce((
      select jsonb_agg(jsonb_build_object(
        'exerciseId', records.exercise_id,
        'exerciseName', records.exercise_name,
        'weight', records.weight_kg,
        'reps', records.reps,
        'date', records.workout_date
      ) order by records.weight_kg desc)
      from (
        select we.exercise_id, we.exercise_name, max(ws.weight_kg) as weight_kg,
          (array_agg(ws.reps order by ws.weight_kg desc))[1] as reps,
          (array_agg(w.workout_date order by ws.weight_kg desc))[1] as workout_date
        from public.workouts w
        join public.workout_exercises we on we.workout_id = w.id
        join public.workout_sets ws on ws.workout_exercise_id = we.id
        where w.user_id = target.id and w.completed and not we.bodyweight
        group by we.exercise_id, we.exercise_name
      ) records
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

create or replace function public.search_profiles_by_username(p_username text)
returns table (id uuid, username text, display_name text, is_private boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  return query
  select p.id, p.username, p.display_name, p.is_private
  from public.profiles p
  where p.username = lower(p_username)
    and p.id <> auth.uid()
    and not exists (
      select 1 from public.profile_blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = auth.uid())
    )
  limit 1;
end;
$$;

create or replace function public.friend_directory()
returns table (id uuid, username text, display_name text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  return query
  select p.id, p.username, p.display_name
  from public.profiles p
  where p.id <> auth.uid()
    and not exists (
      select 1 from public.profile_blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = auth.uid())
    )
    and (
      exists (select 1 from public.friendships f where
        f.user_low = least(auth.uid(), p.id) and f.user_high = greatest(auth.uid(), p.id))
      or exists (select 1 from public.friend_requests r where r.status = 'pending'
        and ((r.sender_id = auth.uid() and r.receiver_id = p.id)
          or (r.sender_id = p.id and r.receiver_id = auth.uid())))
    )
  order by p.username
  limit 100;
end;
$$;
create or replace function public.block_profile(profile_username text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  select id into target_id from public.profiles where username = lower(profile_username);
  if target_id is null or target_id = auth.uid() then
    raise exception 'Profile cannot be blocked';
  end if;
  insert into public.profile_blocks (blocker_id, blocked_id)
  values (auth.uid(), target_id)
  on conflict do nothing;
  delete from public.friendships
  where user_low = least(auth.uid(), target_id) and user_high = greatest(auth.uid(), target_id);
  update public.friend_requests set status = 'cancelled'
  where status = 'pending'
    and ((sender_id = auth.uid() and receiver_id = target_id)
      or (sender_id = target_id and receiver_id = auth.uid()));
  update public.challenges c set status = 'cancelled'
  where c.status in ('pending', 'active')
    and exists (
      select 1 from public.challenge_participants a
      join public.challenge_participants b on b.challenge_id = a.challenge_id
      where a.challenge_id = c.id and a.user_id = auth.uid() and b.user_id = target_id
    );
end;
$$;

create or replace function public.is_challenge_participant(p_challenge_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.challenge_participants cp
    where cp.challenge_id = p_challenge_id and cp.user_id = auth.uid()
  );
$$;

create or replace function public.is_challenge_creator(p_challenge_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.challenges c
    where c.id = p_challenge_id and c.created_by = auth.uid()
  );
$$;

create or replace function public.create_friend_challenge(challenge_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_challenge_id uuid;
  opponent_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  opponent_id := (challenge_payload ->> 'opponent_id')::uuid;
  if opponent_id = auth.uid() or not exists (
    select 1 from public.friendships f
    where f.user_low = least(auth.uid(), opponent_id)
      and f.user_high = greatest(auth.uid(), opponent_id)
  ) then
    raise exception 'Challenges require an accepted friend';
  end if;
  if exists (
    select 1 from public.profile_blocks b
    where (b.blocker_id = auth.uid() and b.blocked_id = opponent_id)
       or (b.blocker_id = opponent_id and b.blocked_id = auth.uid())
  ) then
    raise exception 'Challenges are unavailable for blocked profiles';
  end if;

  insert into public.challenges (
    created_by, kind, title, description, starts_at, ends_at,
    target_workouts, exercise_id, baseline_kg, target_kg
  ) values (
    auth.uid(),
    challenge_payload ->> 'kind',
    challenge_payload ->> 'title',
    coalesce(challenge_payload ->> 'description', ''),
    (challenge_payload ->> 'starts_at')::timestamptz,
    (challenge_payload ->> 'ends_at')::timestamptz,
    nullif(challenge_payload ->> 'target_workouts', '')::integer,
    nullif(challenge_payload ->> 'exercise_id', ''),
    nullif(challenge_payload ->> 'baseline_kg', '')::numeric,
    nullif(challenge_payload ->> 'target_kg', '')::numeric
  ) returning id into new_challenge_id;

  insert into public.challenge_participants (challenge_id, user_id, invited_by, status)
  values
    (new_challenge_id, auth.uid(), auth.uid(), 'accepted'),
    (new_challenge_id, opponent_id, auth.uid(), 'pending');
  return new_challenge_id;
end;
$$;

create or replace function public.respond_to_challenge(p_challenge_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p_status not in ('accepted', 'rejected') then
    raise exception 'Invalid challenge response';
  end if;
  if not exists (
    select 1 from public.challenges c
    where c.id = p_challenge_id and c.status = 'pending' and c.ends_at > now()
  ) then
    raise exception 'Challenge invitation has expired or was cancelled';
  end if;
  update public.challenge_participants
  set status = p_status, responded_at = now()
  where challenge_id = p_challenge_id and user_id = auth.uid() and status = 'pending';
  if not found then
    raise exception 'Challenge invitation is not available';
  end if;
  if p_status = 'accepted' then
    update public.challenges set status = 'active'
    where id = p_challenge_id and status = 'pending';
  end if;
end;
$$;

create or replace function public.block_profile(profile_username text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  select id into target_id from public.profiles where username = lower(profile_username);
  if target_id is null or target_id = auth.uid() then
    raise exception 'Profile cannot be blocked';
  end if;
  insert into public.profile_blocks (blocker_id, blocked_id)
  values (auth.uid(), target_id)
  on conflict do nothing;
  delete from public.friendships
  where user_low = least(auth.uid(), target_id) and user_high = greatest(auth.uid(), target_id);
  update public.friend_requests set status = 'cancelled'
  where status = 'pending'
    and ((sender_id = auth.uid() and receiver_id = target_id)
      or (sender_id = target_id and receiver_id = auth.uid()));
end;
$$;

revoke all on function public.accept_friend_request(uuid) from public, anon;
revoke all on function public.challenge_progress(uuid) from public, anon;
revoke all on function public.can_view_profile(uuid) from public, anon;
revoke all on function public.is_profile_blocked(uuid) from public, anon;
revoke all on function public.is_challenge_participant(uuid) from public, anon;
revoke all on function public.is_challenge_creator(uuid) from public, anon;
revoke all on function public.create_friend_challenge(jsonb) from public, anon;
revoke all on function public.respond_to_challenge(uuid, text) from public, anon;
revoke all on function public.friends_weekly_leaderboard() from public, anon;
revoke all on function public.public_profile_summary(text) from public, anon;
revoke all on function public.search_profiles_by_username(text) from public, anon;
revoke all on function public.friend_directory() from public, anon;
revoke all on function public.block_profile(text) from public, anon;
grant execute on function public.accept_friend_request(uuid) to authenticated;
grant execute on function public.challenge_progress(uuid) to authenticated;
grant execute on function public.can_view_profile(uuid) to authenticated;
grant execute on function public.is_profile_blocked(uuid) to authenticated;
grant execute on function public.is_challenge_participant(uuid) to authenticated;
grant execute on function public.is_challenge_creator(uuid) to authenticated;
grant execute on function public.create_friend_challenge(jsonb) to authenticated;
grant execute on function public.respond_to_challenge(uuid, text) to authenticated;
grant execute on function public.friends_weekly_leaderboard() to authenticated;
grant execute on function public.public_profile_summary(text) to authenticated;
grant execute on function public.search_profiles_by_username(text) to authenticated;
grant execute on function public.friend_directory() to authenticated;
grant execute on function public.block_profile(text) to authenticated;

alter table public.profiles enable row level security;
alter table public.exercises enable row level security;
alter table public.workouts enable row level security;
alter table public.workout_exercises enable row level security;
alter table public.workout_sets enable row level security;
alter table public.friend_requests enable row level security;
alter table public.friendships enable row level security;
alter table public.profile_blocks enable row level security;
alter table public.account_deletion_requests enable row level security;
alter table public.challenges enable row level security;
alter table public.challenge_participants enable row level security;

create policy "profiles_read_visible" on public.profiles for select to authenticated
using (public.can_view_profile(id));
create policy "profiles_insert_self" on public.profiles for insert to authenticated
with check (id = auth.uid());
create policy "profiles_update_self" on public.profiles for update to authenticated
using (id = auth.uid()) with check (id = auth.uid());

create policy "exercises_read_all" on public.exercises for select to anon, authenticated using (true);

create policy "workouts_select_owner" on public.workouts for select to authenticated using (user_id = auth.uid());
create policy "workouts_insert_owner" on public.workouts for insert to authenticated with check (user_id = auth.uid());
create policy "workouts_update_owner" on public.workouts for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "workouts_delete_owner" on public.workouts for delete to authenticated using (user_id = auth.uid());

create policy "workout_exercises_owner_access" on public.workout_exercises for all to authenticated
using (exists (select 1 from public.workouts w where w.id = workout_id and w.user_id = auth.uid()))
with check (exists (select 1 from public.workouts w where w.id = workout_id and w.user_id = auth.uid()));
create policy "workout_sets_owner_access" on public.workout_sets for all to authenticated
using (exists (
  select 1 from public.workout_exercises we join public.workouts w on w.id = we.workout_id
  where we.id = workout_exercise_id and w.user_id = auth.uid()
))
with check (exists (
  select 1 from public.workout_exercises we join public.workouts w on w.id = we.workout_id
  where we.id = workout_exercise_id and w.user_id = auth.uid()
));

create policy "friend_requests_read_participant" on public.friend_requests for select to authenticated
using (sender_id = auth.uid() or receiver_id = auth.uid());
create policy "friend_requests_send_self" on public.friend_requests for insert to authenticated
with check (sender_id = auth.uid() and receiver_id <> auth.uid() and not public.is_profile_blocked(receiver_id));
create policy "friend_requests_update_receiver" on public.friend_requests for update to authenticated
using (receiver_id = auth.uid() and status = 'pending')
with check (receiver_id = auth.uid() and status = 'rejected');
create policy "friend_requests_cancel_sender" on public.friend_requests for delete to authenticated
using (sender_id = auth.uid() and status = 'pending');

create policy "friendships_read_member" on public.friendships for select to authenticated
using (user_low = auth.uid() or user_high = auth.uid());
create policy "friendships_delete_member" on public.friendships for delete to authenticated
using (user_low = auth.uid() or user_high = auth.uid());
create policy "profile_blocks_read_owner" on public.profile_blocks for select to authenticated
using (blocker_id = auth.uid());
create policy "profile_blocks_insert_owner" on public.profile_blocks for insert to authenticated
with check (blocker_id = auth.uid() and blocked_id <> auth.uid());
create policy "profile_blocks_delete_owner" on public.profile_blocks for delete to authenticated
using (blocker_id = auth.uid());
create policy "deletion_request_read_owner" on public.account_deletion_requests for select to authenticated
using (user_id = auth.uid());
create policy "deletion_request_insert_owner" on public.account_deletion_requests for insert to authenticated
with check (user_id = auth.uid() and status = 'pending');

create policy "challenges_read_participant" on public.challenges for select to authenticated
using (public.is_challenge_participant(id));
create policy "challenges_create_owner" on public.challenges for insert to authenticated
with check (created_by = auth.uid());
create policy "challenges_update_creator" on public.challenges for update to authenticated
using (created_by = auth.uid()) with check (created_by = auth.uid());
create policy "challenges_delete_creator" on public.challenges for delete to authenticated
using (created_by = auth.uid() and status = 'pending');

create policy "challenge_participants_read_peer" on public.challenge_participants for select to authenticated
using (public.is_challenge_participant(challenge_id));
create policy "challenge_participants_leave" on public.challenge_participants for delete to authenticated
using (user_id = auth.uid() and status = 'pending');

insert into public.exercises (id, name_uk, muscle_group, bodyweight) values
  ('bench', 'Жим штанги лежачи', 'Груди', false),
  ('squat', 'Присідання зі штангою', 'Ноги', false),
  ('deadlift', 'Станова тяга', 'Спина', false),
  ('ohp', 'Жим штанги стоячи', 'Плечі', false),
  ('pullup', 'Підтягування', 'Спина', true),
  ('row', 'Тяга штанги в нахилі', 'Спина', false),
  ('curl', 'Згинання рук з гантелями', 'Біцепс', false),
  ('legpress', 'Жим ногами', 'Ноги', false)
on conflict (id) do update set name_uk = excluded.name_uk, muscle_group = excluded.muscle_group, bodyweight = excluded.bodyweight;

grant select on public.exercises to anon, authenticated;
grant select, insert, update, delete on public.profiles, public.workouts, public.workout_exercises, public.workout_sets, public.friend_requests, public.friendships, public.profile_blocks, public.challenges to authenticated;
grant select, insert on public.account_deletion_requests to authenticated;
grant select, delete on public.challenge_participants to authenticated;
grant execute on function public.save_workout(jsonb) to authenticated;
grant execute on function public.accept_friend_request(uuid) to authenticated;
grant execute on function public.challenge_progress(uuid) to authenticated;
grant execute on function public.create_friend_challenge(jsonb) to authenticated;
grant execute on function public.respond_to_challenge(uuid, text) to authenticated;
grant execute on function public.friends_weekly_leaderboard() to authenticated;
grant execute on function public.public_profile_summary(text) to authenticated;
