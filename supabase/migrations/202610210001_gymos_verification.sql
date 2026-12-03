alter table public.challenges
  add column verification_standard text not null default 'casual'
  check (verification_standard in ('casual', 'verified_only'));

alter table public.challenges
  add constraint challenges_verified_only_exercise_check
  check (verification_standard = 'casual' or kind = 'exercise');

create table public.verification_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  exercise_id text not null references public.exercises(id) on delete restrict,
  challenge_id uuid references public.challenges(id) on delete set null,
  status text not null check (status in (
    'claimed', 'evidence_submitted', 'verified', 'rejected',
    'needs_more_evidence', 'under_appeal', 'revoked'
  )),
  result numeric(7,2) not null check (result > 0 and result <= 1000),
  unit text not null check (unit in ('kg', 'lb')),
  reps integer not null check (reps between 1 and 1000),
  performed_on date not null,
  context text not null default '' check (char_length(context) <= 1000),
  verification_method text,
  reviewer_id uuid,
  decision_reason text,
  submitted_at timestamptz not null default now(),
  evidence_consent_at timestamptz,
  verified_at timestamptz,
  check (
    (status = 'verified' and verification_method is not null and reviewer_id is not null and verified_at is not null)
    or status <> 'verified'
  )
);
create index verification_submissions_user_date_idx
  on public.verification_submissions(user_id, submitted_at desc);
create index verification_submissions_queue_idx
  on public.verification_submissions(status, submitted_at)
  where status in ('evidence_submitted', 'needs_more_evidence', 'under_appeal');
create index verification_submissions_challenge_idx
  on public.verification_submissions(challenge_id, user_id, status);

create table public.verification_evidence (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.verification_submissions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null unique,
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  file_name text not null check (char_length(file_name) between 1 and 255),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  automated_checks jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, sha256)
);
create index verification_evidence_submission_idx on public.verification_evidence(submission_id);
create index verification_evidence_sha256_idx on public.verification_evidence(sha256);

create table public.verification_reviews (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.verification_submissions(id) on delete cascade,
  reviewer_id uuid not null,
  action text not null check (action in ('approve', 'reject', 'request_more', 'escalate', 'revoke')),
  reason text not null check (char_length(reason) between 1 and 2000),
  reviewer_notes text not null default '' check (char_length(reviewer_notes) <= 4000),
  created_at timestamptz not null default now()
);
create index verification_reviews_submission_idx
  on public.verification_reviews(submission_id, created_at desc);

create table public.verification_events (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.verification_submissions(id) on delete cascade,
  actor_id uuid,
  event_type text not null,
  from_status text,
  to_status text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index verification_events_submission_idx
  on public.verification_events(submission_id, created_at desc);

create table public.verification_appeals (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.verification_submissions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(reason) between 10 and 2000),
  status text not null default 'pending' check (status in ('pending', 'resolved')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (submission_id)
);
create index verification_appeals_queue_idx on public.verification_appeals(status, created_at);

create or replace function public.is_verification_reviewer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role' = 'moderator', false);
$$;

create or replace function public.challenge_verification_pending(p_challenge_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_challenge_participant(p_challenge_id) then
    raise exception 'Not a participant in this challenge';
  end if;
  return exists (
    select 1 from public.verification_submissions s
    where s.challenge_id = p_challenge_id
      and s.status in ('evidence_submitted', 'needs_more_evidence', 'under_appeal')
  );
end;
$$;

alter table public.verification_submissions enable row level security;
alter table public.verification_evidence enable row level security;
alter table public.verification_reviews enable row level security;
alter table public.verification_events enable row level security;
alter table public.verification_appeals enable row level security;

create policy "verification_submissions_read_owner_or_reviewer"
  on public.verification_submissions for select to authenticated
  using (user_id = auth.uid() or public.is_verification_reviewer());
create policy "verification_evidence_read_owner_or_reviewer"
  on public.verification_evidence for select to authenticated
  using (user_id = auth.uid() or public.is_verification_reviewer());
create policy "verification_reviews_read_reviewer"
  on public.verification_reviews for select to authenticated
  using (public.is_verification_reviewer());
create policy "verification_events_read_owner_or_reviewer"
  on public.verification_events for select to authenticated
  using (
    public.is_verification_reviewer()
    or exists (
      select 1 from public.verification_submissions s
      where s.id = submission_id and s.user_id = auth.uid()
    )
  );
create policy "verification_appeals_read_owner_or_reviewer"
  on public.verification_appeals for select to authenticated
  using (user_id = auth.uid() or public.is_verification_reviewer());

revoke all on public.verification_submissions, public.verification_evidence,
  public.verification_reviews, public.verification_events, public.verification_appeals
  from anon, authenticated;
grant select on public.verification_submissions, public.verification_evidence,
  public.verification_reviews, public.verification_events, public.verification_appeals
  to authenticated;

create or replace function public.submit_verification(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid := coalesce(nullif(p_payload ->> 'submission_id', '')::uuid, gen_random_uuid());
  challenge_row public.challenges%rowtype;
  initial_status text;
  evidence_path text;
  duplicate_count integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  evidence_path := nullif(p_payload ->> 'storage_path', '');
  initial_status := case when evidence_path is null then 'claimed' else 'evidence_submitted' end;
  if evidence_path is not null and p_payload ->> 'evidence_consent' <> 'true' then
    raise exception 'Consent is required before evidence upload';
  end if;
  if evidence_path is null and p_payload ->> 'category' = 'verified_competition' then
    raise exception 'Evidence is required for verified competitions';
  end if;
  if p_payload ? 'challenge_id' and nullif(p_payload ->> 'challenge_id', '') is not null then
    select * into challenge_row from public.challenges
    where id = (p_payload ->> 'challenge_id')::uuid;
    if not found or challenge_row.status not in ('pending', 'active')
      or now() < challenge_row.starts_at or now() > challenge_row.ends_at
      or not exists (
        select 1 from public.challenge_participants cp
        where cp.challenge_id = challenge_row.id and cp.user_id = auth.uid() and cp.status = 'accepted'
      ) then
      raise exception 'Challenge is unavailable for this submission';
    end if;
    if challenge_row.kind <> 'exercise' or challenge_row.exercise_id <> p_payload ->> 'exercise_id' then
      raise exception 'Submission exercise does not match the challenge';
    end if;
    if (p_payload ->> 'performed_on')::date < challenge_row.starts_at::date
      or (p_payload ->> 'performed_on')::date > challenge_row.ends_at::date then
      raise exception 'Performance date is outside the challenge period';
    end if;
    if challenge_row.verification_standard = 'verified_only'
      and (evidence_path is null or (p_payload ->> 'reps')::integer <> 1) then
      raise exception 'Verified-only strength attempts require evidence and one repetition';
    end if;
  end if;

  insert into public.verification_submissions (
    id, user_id, exercise_id, challenge_id, status, result, unit, reps, performed_on, context, evidence_consent_at
  ) values (
    new_id,
    auth.uid(),
    p_payload ->> 'exercise_id',
    nullif(p_payload ->> 'challenge_id', '')::uuid,
    initial_status,
    (p_payload ->> 'result')::numeric,
    p_payload ->> 'unit',
    (p_payload ->> 'reps')::integer,
    (p_payload ->> 'performed_on')::date,
    coalesce(p_payload ->> 'context', ''),
    case when evidence_path is null then null else now() end
  ) returning id into new_id;

  if evidence_path is not null then
    if evidence_path !~ ('^' || auth.uid()::text || '/' || new_id::text || '/[^/]+$') then
      raise exception 'Invalid evidence storage path';
    end if;
    if not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'verification-evidence' and o.name = evidence_path
    ) then
      raise exception 'Uploaded evidence object was not found in private storage';
    end if;
    select count(*)::integer into duplicate_count
      from public.verification_evidence e where e.sha256 = p_payload ->> 'sha256';
    insert into public.verification_evidence (
      submission_id, user_id, storage_path, sha256, file_name, mime_type, size_bytes, automated_checks
    ) values (
      new_id, auth.uid(), evidence_path, p_payload ->> 'sha256', p_payload ->> 'file_name',
      p_payload ->> 'mime_type', (p_payload ->> 'size_bytes')::integer,
      coalesce(p_payload -> 'automated_checks', '{}'::jsonb)
        || jsonb_build_object('matching_file_count', duplicate_count)
    );
  end if;
  insert into public.verification_events (submission_id, actor_id, event_type, to_status, details)
  values (new_id, auth.uid(), 'submitted', initial_status,
    jsonb_build_object('evidence_attached', evidence_path is not null));
  return new_id;
end;
$$;

create or replace function public.add_verification_evidence(p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  submission_row public.verification_submissions%rowtype;
  evidence_path text := p_payload ->> 'storage_path';
  duplicate_count integer;
begin
  select * into submission_row from public.verification_submissions
  where id = (p_payload ->> 'submission_id')::uuid and user_id = auth.uid()
  for update;
  if not found or submission_row.status <> 'needs_more_evidence' then
    raise exception 'Submission is not accepting additional evidence';
  end if;
  if evidence_path !~ ('^' || auth.uid()::text || '/' || submission_row.id::text || '/[^/]+$') then
    raise exception 'Invalid evidence storage path';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'verification-evidence' and o.name = evidence_path
  ) then
    raise exception 'Uploaded evidence object was not found in private storage';
  end if;
  select count(*)::integer into duplicate_count
    from public.verification_evidence e where e.sha256 = p_payload ->> 'sha256';
  insert into public.verification_evidence (
    submission_id, user_id, storage_path, sha256, file_name, mime_type, size_bytes, automated_checks
  ) values (
    submission_row.id, auth.uid(), evidence_path, p_payload ->> 'sha256', p_payload ->> 'file_name',
    p_payload ->> 'mime_type', (p_payload ->> 'size_bytes')::integer,
    coalesce(p_payload -> 'automated_checks', '{}'::jsonb)
      || jsonb_build_object('matching_file_count', duplicate_count)
  );
  update public.verification_submissions set status = 'evidence_submitted'
    where id = submission_row.id;
  insert into public.verification_events (submission_id, actor_id, event_type, from_status, to_status)
    values (submission_row.id, auth.uid(), 'additional_evidence_submitted', 'needs_more_evidence', 'evidence_submitted');
end;
$$;

create or replace function public.appeal_verification(p_submission_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  appeal_id uuid;
begin
  if char_length(trim(p_reason)) < 10 or char_length(p_reason) > 2000 then
    raise exception 'Appeal reason must be between 10 and 2000 characters';
  end if;
  update public.verification_submissions
    set status = 'under_appeal'
    where id = p_submission_id and user_id = auth.uid() and status = 'rejected';
  if not found then raise exception 'Submission cannot be appealed'; end if;
  insert into public.verification_appeals (submission_id, user_id, reason)
    values (p_submission_id, auth.uid(), trim(p_reason)) returning id into appeal_id;
  insert into public.verification_events (submission_id, actor_id, event_type, from_status, to_status)
    values (p_submission_id, auth.uid(), 'appealed', 'rejected', 'under_appeal');
  return appeal_id;
end;
$$;

create or replace function public.review_verification(
  p_submission_id uuid,
  p_action text,
  p_reason text,
  p_reviewer_notes text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  submission_row public.verification_submissions%rowtype;
  next_status text;
begin
  if not public.is_verification_reviewer() then raise exception 'Moderator permission required'; end if;
  if p_action not in ('approve', 'reject', 'request_more', 'escalate', 'revoke')
    or char_length(trim(p_reason)) = 0 or char_length(p_reason) > 2000
    or char_length(p_reviewer_notes) > 4000 then
    raise exception 'Invalid review decision';
  end if;
  select * into submission_row from public.verification_submissions
  where id = p_submission_id for update;
  if not found then raise exception 'Submission not found'; end if;
  if submission_row.user_id = auth.uid() then raise exception 'Reviewers cannot decide their own submissions'; end if;
  if submission_row.status not in ('evidence_submitted', 'needs_more_evidence', 'under_appeal', 'verified') then
    raise exception 'Submission cannot be reviewed from its current status';
  end if;
  if p_action = 'approve' and not exists (
    select 1 from public.verification_evidence e where e.submission_id = submission_row.id
  ) then raise exception 'Evidence is required before approval'; end if;
  if p_action = 'reject' and char_length(trim(p_reason)) < 3 then
    raise exception 'A rejection reason is required';
  end if;

  next_status := case p_action
    when 'approve' then 'verified'
    when 'reject' then 'rejected'
    when 'request_more' then 'needs_more_evidence'
    when 'escalate' then 'under_appeal'
    when 'revoke' then 'revoked'
  end;
  insert into public.verification_reviews (submission_id, reviewer_id, action, reason, reviewer_notes)
    values (submission_row.id, auth.uid(), p_action, trim(p_reason), coalesce(p_reviewer_notes, ''));
  update public.verification_submissions set
    status = next_status,
    verification_method = case when p_action = 'approve' then 'moderator_review' else null end,
    reviewer_id = case when p_action in ('approve', 'reject', 'revoke') then auth.uid() else null end,
    decision_reason = trim(p_reason),
    verified_at = case when p_action = 'approve' then now() else null end
    where id = submission_row.id;
  update public.verification_appeals set status = 'resolved', resolved_at = now()
    where submission_id = submission_row.id and status = 'pending';
  insert into public.verification_events (submission_id, actor_id, event_type, from_status, to_status, details)
    values (submission_row.id, auth.uid(), p_action, submission_row.status, next_status,
      jsonb_build_object('reason', trim(p_reason)));
end;
$$;

revoke all on function public.is_verification_reviewer() from public, anon;
revoke all on function public.challenge_verification_pending(uuid) from public, anon;
revoke all on function public.submit_verification(jsonb) from public, anon;
revoke all on function public.add_verification_evidence(jsonb) from public, anon;
revoke all on function public.appeal_verification(uuid, text) from public, anon;
revoke all on function public.review_verification(uuid, text, text, text) from public, anon;
grant execute on function public.is_verification_reviewer() to authenticated;
grant execute on function public.challenge_verification_pending(uuid) to authenticated;
grant execute on function public.submit_verification(jsonb) to authenticated;
grant execute on function public.add_verification_evidence(jsonb) to authenticated;
grant execute on function public.appeal_verification(uuid, text) to authenticated;
grant execute on function public.review_verification(uuid, text, text, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('verification-evidence', 'verification-evidence', false, 10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "verification_evidence_storage_insert_owner"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'verification-evidence'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "verification_evidence_storage_read_owner_or_reviewer"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'verification-evidence'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_verification_reviewer()
    )
  );
create policy "verification_evidence_storage_delete_owner"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'verification-evidence'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not exists (
      select 1 from public.verification_evidence e where e.storage_path = name
    )
  );

create or replace function public.guard_accepted_challenge_rules()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (
    select 1 from public.challenge_participants
    where challenge_id = old.id and status = 'accepted'
  ) and row(
    old.created_by, old.kind, old.title, old.description, old.starts_at, old.ends_at,
    old.target_workouts, old.exercise_id, old.baseline_kg, old.target_kg, old.verification_standard
  ) is distinct from row(
    new.created_by, new.kind, new.title, new.description, new.starts_at, new.ends_at,
    new.target_workouts, new.exercise_id, new.baseline_kg, new.target_kg, new.verification_standard
  ) then
    raise exception 'Challenge rules are locked after acceptance';
  end if;
  return new;
end;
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
  challenge_standard text := coalesce(challenge_payload ->> 'verification_standard', 'casual');
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if challenge_standard not in ('casual', 'verified_only') then raise exception 'Invalid verification standard'; end if;
  opponent_id := (challenge_payload ->> 'opponent_id')::uuid;
  if opponent_id = auth.uid() or not exists (
    select 1 from public.friendships f
    where f.user_low = least(auth.uid(), opponent_id) and f.user_high = greatest(auth.uid(), opponent_id)
  ) then raise exception 'Challenges require an accepted friend'; end if;
  if exists (
    select 1 from public.profile_blocks b
    where (b.blocker_id = auth.uid() and b.blocked_id = opponent_id)
       or (b.blocker_id = opponent_id and b.blocked_id = auth.uid())
  ) then raise exception 'Challenges are unavailable for blocked profiles'; end if;
  if challenge_standard = 'verified_only' and challenge_payload ->> 'kind' <> 'exercise' then
    raise exception 'Verified-only battles require a strength exercise';
  end if;

  insert into public.challenges (
    created_by, kind, title, description, starts_at, ends_at,
    target_workouts, exercise_id, baseline_kg, target_kg, verification_standard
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
    nullif(challenge_payload ->> 'target_kg', '')::numeric,
    challenge_standard
  ) returning id into new_challenge_id;
  insert into public.challenge_participants (challenge_id, user_id, invited_by, status)
  values
    (new_challenge_id, auth.uid(), auth.uid(), 'accepted'),
    (new_challenge_id, opponent_id, auth.uid(), 'pending');
  return new_challenge_id;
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
    where cp.challenge_id = p_challenge_id and cp.user_id = auth.uid() and cp.status <> 'rejected'
  ) then raise exception 'Not a participant in this challenge'; end if;
  select * into challenge_row from public.challenges where id = p_challenge_id;
  if not found then raise exception 'Challenge not found'; end if;
  return query
  select cp.user_id, p.username,
    case
      when cp.status <> 'accepted' then 0
      when challenge_row.verification_standard = 'verified_only' then least(100, greatest(0, round((
        coalesce((select max(case when s.unit = 'lb' then s.result * 0.45359237 else s.result end) from public.verification_submissions s
          where s.challenge_id = challenge_row.id and s.user_id = cp.user_id
            and s.status = 'verified' and s.exercise_id = challenge_row.exercise_id),
          challenge_row.baseline_kg) - challenge_row.baseline_kg
      ) / (challenge_row.target_kg - challenge_row.baseline_kg) * 100)::integer))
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
  user_id uuid, username text, display_name text, battles_count integer,
  wins integer, ties integer, losses integer, points integer
)
language sql
stable
security definer
set search_path = public
as $$
  with visible_battles as (
    select c.id, c.kind, c.starts_at, c.ends_at, c.target_workouts, c.exercise_id,
      c.baseline_kg, c.target_kg, c.verification_standard
    from public.challenges c
    where c.status <> 'cancelled' and c.ends_at <= now()
      and exists (select 1 from public.challenge_participants me
        where me.challenge_id = c.id and me.user_id = auth.uid() and me.status = 'accepted')
      and (select count(*) from public.challenge_participants accepted
        where accepted.challenge_id = c.id and accepted.status = 'accepted') = 2
      and (c.verification_standard <> 'verified_only' or not exists (
        select 1 from public.verification_submissions s
        where s.challenge_id = c.id and s.status in ('evidence_submitted', 'needs_more_evidence', 'under_appeal')
      ))
  ),
  scores as (
    select c.id as challenge_id, cp.user_id, p.username, p.display_name,
      case
        when c.verification_standard = 'verified_only' then least(100, greatest(0, round((
          coalesce((select max(case when s.unit = 'lb' then s.result * 0.45359237 else s.result end) from public.verification_submissions s
            where s.challenge_id = c.id and s.user_id = cp.user_id
              and s.status = 'verified' and s.exercise_id = c.exercise_id),
            c.baseline_kg) - c.baseline_kg
        ) / (c.target_kg - c.baseline_kg) * 100)::integer))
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
    join public.challenge_participants cp on cp.challenge_id = c.id and cp.status = 'accepted'
    join public.profiles p on p.id = cp.user_id
  ),
  results as (
    select a.user_id, a.username, a.display_name,
      case when a.score > b.score then 1 else 0 end as won,
      case when a.score = b.score then 1 else 0 end as tied,
      case when a.score < b.score then 1 else 0 end as lost,
      case when a.score > b.score then 3 when a.score = b.score then 1 else 0 end as points
    from scores a join scores b on b.challenge_id = a.challenge_id and b.user_id <> a.user_id
  )
  select r.user_id, r.username, r.display_name, count(*)::integer,
    sum(r.won)::integer, sum(r.tied)::integer, sum(r.lost)::integer, sum(r.points)::integer
  from results r
  group by r.user_id, r.username, r.display_name
  order by sum(r.points) desc, sum(r.won) desc, sum(r.tied) desc, count(*) desc, r.username;
$$;
