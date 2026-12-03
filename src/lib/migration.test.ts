import { readdir, readFile } from "node:fs/promises";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const userOne = "00000000-0000-4000-8000-000000000001";
const userTwo = "00000000-0000-4000-8000-000000000002";
const userThree = "00000000-0000-4000-8000-000000000003";
const workoutOne = "10000000-0000-4000-8000-000000000001";
const workoutTwo = "10000000-0000-4000-8000-000000000002";
const completedBattleId = "50000000-0000-4000-8000-000000000001";
let database: PGlite;

async function saveWorkoutAs(userId: string, workoutId: string) {
  const payload = JSON.stringify({
    id: workoutId,
    title: "Перевірка ізоляції",
    workout_date: "2026-10-19T10:00:00.000Z",
    exercises: [{
      id: workoutId.replace("100", "200"),
      exercise_id: "bench",
      exercise_name: "Жим штанги лежачи",
      bodyweight: false,
      sort_order: 0,
      sets: [{
        id: workoutId.replace("100", "300"),
        weight_kg: 80,
        reps: 5,
        rpe: 8,
        set_number: 1,
      }],
    }],
  });
  await database.exec(`set role authenticated; set request.jwt.claim.sub = '${userId}'; select public.save_workout('${payload}'::jsonb); reset role;`);
}

async function queryAs<T extends Record<string, unknown>>(userId: string, sql: string, claims = "{}") {
  const safeClaims = claims.replace(/'/g, "''");
  await database.exec(`set role authenticated; set request.jwt.claim.sub = '${userId}'; set request.jwt.claims = '${safeClaims}';`);
  const result = await database.query<T>(sql);
  await database.exec("reset role;");
  return result;
}

describe("Supabase migration and workout authorization", () => {
  beforeAll(async () => {
    database = new PGlite();
    await database.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (
        id uuid primary key,
        email text,
        raw_user_meta_data jsonb not null default '{}'::jsonb
      );
      create function auth.uid() returns uuid
        language sql stable
        as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create function auth.jwt() returns jsonb
        language sql stable
        as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
      grant usage on schema auth to anon, authenticated;
      grant execute on function auth.uid() to anon, authenticated;
      grant execute on function auth.jwt() to anon, authenticated;
      create schema storage;
      create table storage.buckets (
        id text primary key, name text not null, public boolean not null default false,
        file_size_limit bigint, allowed_mime_types text[]
      );
      create table storage.objects (
        id uuid primary key default gen_random_uuid(), bucket_id text, name text
      );
      alter table storage.objects enable row level security;
      create function storage.foldername(name text) returns text[]
        language sql immutable as $$ select string_to_array(name, '/') $$;
      grant usage on schema storage to anon, authenticated;
      grant select, insert, delete on storage.objects to authenticated;
      grant all on storage.buckets to authenticated;
    `);
    const migrationDirectory = new URL("../../supabase/migrations/", import.meta.url);
    const migrationFiles = (await readdir(migrationDirectory))
      .filter((filename) => filename.endsWith(".sql"))
      .sort();
    for (const filename of migrationFiles) {
      await database.exec(await readFile(new URL(`../../supabase/migrations/${filename}`, import.meta.url), "utf8"));
    }
    await database.exec(`
      insert into auth.users (id, email, raw_user_meta_data) values
        ('${userOne}', 'private-one@example.invalid', '{"username":"one.user","display_name":"Користувач Один"}'),
        ('${userTwo}', 'private-two@example.invalid', '{"username":"two.user","display_name":"Користувач Два"}'),
        ('${userThree}', 'private-three@example.invalid', '{"username":"three.user","display_name":"Користувач Три"}');
    `);
    await saveWorkoutAs(userOne, workoutOne);
    await saveWorkoutAs(userTwo, workoutTwo);
  }, 30_000);

  afterAll(async () => {
    await database?.close();
  });

  it("applies the schema and seeds the exercise catalog", async () => {
    const result = await database.query<{ count: number }>("select count(*)::integer as count from public.exercises");
    expect(result.rows[0]?.count).toBe(8);
  });

  it("keeps workout rows and child sets private to the owner", async () => {
    const own = await queryAs<{ count: number }>(userOne, "select count(*)::integer as count from public.workouts");
    expect(own.rows[0]?.count).toBe(1);
    const other = await queryAs<{ count: number }>(userOne, `select count(*)::integer as count from public.workouts where id = '${workoutTwo}'`);
    expect(other.rows[0]?.count).toBe(0);
    const sets = await queryAs<{ count: number }>(userOne, "select count(*)::integer as count from public.workout_sets");
    expect(sets.rows[0]?.count).toBe(1);
  });

  it("rejects a save attempt that reuses another user's workout UUID", async () => {
    await expect(saveWorkoutAs(userOne, workoutTwo)).rejects.toThrow(/not owned|row-level security/i);
  });

  it("creates friend battles, scores them, and restricts the battle leaderboard", async () => {
    await database.exec(`
      insert into public.friendships (user_low, user_high) values ('${userOne}', '${userTwo}');
    `);

    const created = await queryAs<{ id: string }>(userOne, `
      select public.create_friend_challenge(jsonb_build_object(
        'kind', 'workouts',
        'title', 'Тестовий батл',
        'description', 'Перевірка запрошення та рахунку',
        'starts_at', (now() - interval '13 hours')::text,
        'ends_at', (now() + interval '1 day')::text,
        'opponent_id', '${userTwo}',
        'target_workouts', 2
      )) as id
    `);
    const battleId = created.rows[0]?.id;
    expect(battleId).toBeTruthy();

    const invited = await queryAs<{ status: string }>(
      userTwo,
      `select status from public.challenge_participants where challenge_id = '${battleId}' and user_id = '${userTwo}'`,
    );
    expect(invited.rows[0]?.status).toBe("pending");
    await queryAs(userTwo, `select public.respond_to_challenge('${battleId}', 'accepted')`);

    await database.exec(`
      insert into public.workouts (id, user_id, title, workout_date, completed) values
        ('11000000-0000-4000-8000-000000000001', '${userOne}', 'Батл 1', now() - interval '12 hours', true),
        ('11000000-0000-4000-8000-000000000002', '${userOne}', 'Батл 2', now() - interval '12 hours', true),
        ('11000000-0000-4000-8000-000000000003', '${userTwo}', 'Батл 1', now() - interval '12 hours', true);

      with inserted_exercises as (
        insert into public.workout_exercises (workout_id, exercise_id, exercise_name, bodyweight, sort_order) values
          ('11000000-0000-4000-8000-000000000001', 'bench', 'Жим штанги лежачи', false, 0),
          ('11000000-0000-4000-8000-000000000002', 'bench', 'Жим штанги лежачи', false, 0),
          ('11000000-0000-4000-8000-000000000003', 'bench', 'Жим штанги лежачи', false, 0)
        returning id, workout_id
      )
      insert into public.workout_sets (workout_exercise_id, set_number, weight_kg, reps)
      select id, 1, 80, 5 from inserted_exercises;

      insert into public.challenges (
        id, created_by, kind, title, starts_at, ends_at, target_workouts, status
      ) values (
        '${completedBattleId}', '${userOne}', 'workouts', 'Завершений батл',
        now() - interval '13 hours', now() - interval '1 hour', 2, 'completed'
      );
      insert into public.challenge_participants (challenge_id, user_id, invited_by, status) values
        ('${completedBattleId}', '${userOne}', '${userOne}', 'accepted'),
        ('${completedBattleId}', '${userTwo}', '${userOne}', 'accepted');
    `);

    const progress = await queryAs<{ username: string; progress: number }>(
      userOne,
      `select username, progress from public.challenge_progress('${battleId}')`,
    );
    expect(progress.rows).toEqual([
      { username: "one.user", progress: 100 },
      { username: "two.user", progress: 50 },
    ]);

    const exerciseCreated = await queryAs<{ id: string }>(userOne, `
      select public.create_friend_challenge(jsonb_build_object(
        'kind', 'exercise',
        'title', 'Тест прогресу вправи',
        'description', 'Перевірка рахунку за приріст',
        'starts_at', (now() - interval '13 hours')::text,
        'ends_at', (now() + interval '1 day')::text,
        'opponent_id', '${userTwo}',
        'exercise_id', 'bench',
        'baseline_kg', 60,
        'target_kg', 100
      )) as id
    `);
    const exerciseBattleId = exerciseCreated.rows[0]?.id;
    expect(exerciseBattleId).toBeTruthy();
    await queryAs(userTwo, `select public.respond_to_challenge('${exerciseBattleId}', 'accepted')`);
    const exerciseProgress = await queryAs<{ username: string; progress: number }>(
      userOne,
      `select username, progress from public.challenge_progress('${exerciseBattleId}')`,
    );
    expect(exerciseProgress.rows).toEqual([
      { username: "one.user", progress: 50 },
      { username: "two.user", progress: 50 },
    ]);

    const leaderboard = await queryAs<{ username: string; battles_count: number; wins: number; points: number }>(
      userOne,
      "select username, battles_count, wins, points from public.battle_leaderboard()",
    );
    expect(leaderboard.rows).toEqual([
      { username: "one.user", battles_count: 1, wins: 1, points: 3 },
      { username: "two.user", battles_count: 1, wins: 0, points: 0 },
    ]);

    const privateLeaderboard = await queryAs<{ count: number }>(
      userThree,
      "select count(*)::integer as count from public.battle_leaderboard()",
    );
    expect(privateLeaderboard.rows[0]?.count).toBe(0);
    const privateBattle = await queryAs<{ count: number }>(
      userThree,
      `select count(*)::integer as count from public.challenges where id = '${completedBattleId}'`,
    );
    expect(privateBattle.rows[0]?.count).toBe(0);
    await expect(queryAs(userTwo, `select public.cancel_friend_challenge('${battleId}')`))
      .rejects.toThrow(/Challenge cannot be cancelled/i);
    await queryAs(userOne, `select public.cancel_friend_challenge('${battleId}')`);
    const cancelled = await queryAs<{ status: string }>(
      userOne,
      `select status from public.challenges where id = '${battleId}'`,
    );
    expect(cancelled.rows[0]?.status).toBe("cancelled");
  });

  it("prevents clients from directly changing battle rules or scores", async () => {
    await expect(queryAs(userOne, `update public.challenges set status = 'cancelled' where id = '${completedBattleId}'`))
      .rejects.toThrow(/permission denied/i);
    await expect(queryAs(userOne, `update public.challenge_participants set status = 'rejected' where challenge_id = '${completedBattleId}'`))
      .rejects.toThrow(/permission denied/i);
  });

  it("does not return a private profile summary to a non-friend", async () => {
    const result = await queryAs<{ public_profile_summary: unknown }>(
      userOne,
      "select public.public_profile_summary('three.user') as public_profile_summary",
    );
    expect(result.rows[0]?.public_profile_summary).toBeNull();
  });

  it("does not expose auth email addresses through profiles", async () => {
    const columns = await database.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'profiles'",
    );
    expect(columns.rows.map((row) => row.column_name)).not.toContain("email");
  });

  it("keeps claims pending, private, and ineligible for verified-only battle scores", async () => {
    await database.exec(`insert into public.friendships (user_low, user_high)
      values ('${userOne}', '${userTwo}') on conflict do nothing;`);
    const created = await queryAs<{ id: string }>(userOne, `
      select public.create_friend_challenge(jsonb_build_object(
        'kind', 'exercise', 'title', 'Verified challenge', 'description', 'Manual review',
        'starts_at', (now() - interval '1 hour')::text,
        'ends_at', (now() + interval '2 seconds')::text,
        'opponent_id', '${userTwo}', 'exercise_id', 'bench',
        'baseline_kg', 60, 'target_kg', 100, 'verification_standard', 'verified_only'
      )) as id
    `);
    const challengeId = created.rows[0]?.id;
    expect(challengeId).toBeTruthy();
    await queryAs(userTwo, `select public.respond_to_challenge('${challengeId}', 'accepted')`);
    const payload = JSON.stringify({
      submission_id: "60000000-0000-4000-8000-000000000001",
      exercise_id: "bench", challenge_id: challengeId, category: "verified_competition",
      result: 100, unit: "kg", reps: 1, performed_on: new Date().toISOString().slice(0, 10),
      context: "Пауза на грудях", evidence_consent: true, storage_path: `${userOne}/60000000-0000-4000-8000-000000000001/file.pdf`,
      sha256: "a".repeat(64), file_name: "record.pdf", mime_type: "application/pdf", size_bytes: 12,
    }).replace(/'/g, "''");
    await expect(queryAs(userOne, `select public.submit_verification('${JSON.stringify({
      exercise_id: "bench", challenge_id: challengeId, category: "verified_competition",
      result: 100, unit: "kg", reps: 1, performed_on: new Date().toISOString().slice(0, 10),
      context: "",
    }).replace(/'/g, "''")}'::jsonb)`)).rejects.toThrow(/evidence/i);

    await database.exec(`insert into storage.objects (bucket_id, name) values (
      'verification-evidence', '${userOne}/60000000-0000-4000-8000-000000000001/file.pdf'
    );`);
    const submitted = await queryAs<{ submit_verification: string }>(userOne,
      `select public.submit_verification('${payload}'::jsonb)`);
    const submissionId = submitted.rows[0]?.submit_verification;
    expect(submissionId).toBeTruthy();
    const pendingScore = await queryAs<{ progress: number }>(userOne,
      `select progress from public.challenge_progress('${challengeId}') where participant_id = '${userOne}'`);
    expect(pendingScore.rows[0]?.progress).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 2200));
    const pendingRank = await queryAs<{ battles_count: number }>(userOne,
      "select battles_count from public.battle_leaderboard() where user_id = '" + userOne + "'");
    expect(pendingRank.rows[0]?.battles_count).toBe(1);
    const privateEvidence = await queryAs<{ count: number }>(userTwo,
      `select count(*)::integer as count from public.verification_evidence where submission_id = '${submissionId}'`);
    expect(privateEvidence.rows[0]?.count).toBe(0);
    const privateObject = await queryAs<{ count: number }>(userTwo,
      `select count(*)::integer as count from storage.objects where name = '${userOne}/${submissionId}/file.pdf'`);
    expect(privateObject.rows[0]?.count).toBe(0);
    const ownObject = await queryAs<{ count: number }>(userOne,
      `select count(*)::integer as count from storage.objects where name = '${userOne}/${submissionId}/file.pdf'`);
    expect(ownObject.rows[0]?.count).toBe(1);
    const consent = await queryAs<{ consented: boolean }>(userOne,
      `select evidence_consent_at is not null as consented from public.verification_submissions where id = '${submissionId}'`);
    expect(consent.rows[0]?.consented).toBe(true);
    await expect(queryAs(userTwo,
      `select public.review_verification('${submissionId}', 'approve', 'Not authorized', '')`))
      .rejects.toThrow(/moderator permission/i);
    await expect(queryAs(userOne,
      `select public.review_verification('${submissionId}', 'approve', 'Self review', '')`,
      JSON.stringify({ app_metadata: { role: "moderator" } })))
      .rejects.toThrow(/own submissions/i);

    const claims = JSON.stringify({ app_metadata: { role: "moderator" } });
    await database.exec(`set role authenticated; set request.jwt.claim.sub = '${userThree}'; set request.jwt.claims = '${claims.replace(/'/g, "''")}';`);
    await database.exec(`select public.review_verification('${submissionId}', 'approve', 'Evidence reviewed manually', 'Weight visible in official record'); reset role;`);
    const approvedScore = await queryAs<{ progress: number }>(userOne,
      `select progress from public.challenge_progress('${challengeId}') where participant_id = '${userOne}'`);
    expect(approvedScore.rows[0]?.progress).toBe(100);
    const approvedRank = await queryAs<{ battles_count: number }>(userOne,
      "select battles_count from public.battle_leaderboard() where user_id = '" + userOne + "'");
    expect(approvedRank.rows[0]?.battles_count).toBe(2);
    const review = await database.query<{ action: string; reason: string; created_at: Date }>(
      `select action, reason, created_at from public.verification_reviews where submission_id = '${submissionId}'`,
    );
    expect(review.rows).toHaveLength(1);
    expect(review.rows[0]).toMatchObject({ action: "approve", reason: "Evidence reviewed manually" });
    expect(review.rows[0]?.created_at).toBeTruthy();

    await expect(queryAs(userOne,
      `select public.submit_verification('${JSON.stringify({
        submission_id: "60000000-0000-4000-8000-000000000004",
        exercise_id: "bench", challenge_id: challengeId, category: "verified_competition",
        result: 110, unit: "kg", reps: 1, performed_on: new Date().toISOString().slice(0, 10),
        context: "", storage_path: `${userThree}/60000000-0000-4000-8000-000000000004/late.pdf`,
        sha256: "c".repeat(64), file_name: "late.pdf", mime_type: "application/pdf", size_bytes: 12,
      }).replace(/'/g, "''")}'::jsonb)`))
      .rejects.toThrow(/challenge is unavailable/i);

    await database.exec(`set role authenticated; set request.jwt.claim.sub = '${userThree}'; set request.jwt.claims = '${claims.replace(/'/g, "''")}';`);
    await database.exec(`select public.review_verification('${submissionId}', 'revoke', 'The official record was later withdrawn', ''); reset role;`);
    const revokedProgress = await queryAs<{ progress: number }>(userOne,
      `select progress from public.challenge_progress('${challengeId}') where participant_id = '${userOne}'`);
    expect(revokedProgress.rows[0]?.progress).toBe(0);
  });

  it("prevents duplicate evidence, supports appeals, and preserves reviewer decisions", async () => {
    const payload = JSON.stringify({
      submission_id: "60000000-0000-4000-8000-000000000002",
      exercise_id: "squat", category: "personal", result: 120, unit: "kg", reps: 1,
      performed_on: "2026-10-20", context: "", storage_path: `${userOne}/60000000-0000-4000-8000-000000000002/file.pdf`,
      evidence_consent: true, sha256: "b".repeat(64), file_name: "record.pdf", mime_type: "application/pdf", size_bytes: 12,
    }).replace(/'/g, "''");
    await database.exec(`insert into storage.objects (bucket_id, name) values (
      'verification-evidence', '${userOne}/60000000-0000-4000-8000-000000000002/file.pdf'
    );`);
    const submitted = await queryAs<{ submit_verification: string }>(userOne,
      `select public.submit_verification('${payload}'::jsonb)`);
    const submissionId = submitted.rows[0]?.submit_verification;
    const duplicatePayload = payload
      .replace(userOne, userTwo)
      .replaceAll("60000000-0000-4000-8000-000000000002", "60000000-0000-4000-8000-000000000003");
    await database.exec(`insert into storage.objects (bucket_id, name) values (
      'verification-evidence', '${userTwo}/60000000-0000-4000-8000-000000000003/file.pdf'
    );`);
    const crossUserDuplicate = await queryAs<{ submit_verification: string }>(userTwo,
      `select public.submit_verification('${duplicatePayload}'::jsonb)`);
    const crossUserSubmissionId = crossUserDuplicate.rows[0]?.submit_verification;
    const duplicateWarning = await database.query<{ automated_checks: Record<string, unknown> }>(
      `select automated_checks from public.verification_evidence where submission_id = '${crossUserSubmissionId}'`,
    );
    expect(duplicateWarning.rows[0]?.automated_checks).toMatchObject({ matching_file_count: 1 });
    const sameOwnerDuplicatePayload = payload
      .replaceAll("60000000-0000-4000-8000-000000000002", "60000000-0000-4000-8000-000000000004");
    await database.exec(`insert into storage.objects (bucket_id, name) values (
      'verification-evidence', '${userOne}/60000000-0000-4000-8000-000000000004/file.pdf'
    );`);
    await expect(queryAs(userOne, `select public.submit_verification('${sameOwnerDuplicatePayload}'::jsonb)`))
      .rejects.toThrow(/duplicate key/i);
    const claims = JSON.stringify({ app_metadata: { role: "moderator" } });
    await database.exec(`set role authenticated; set request.jwt.claim.sub = '${userThree}'; set request.jwt.claims = '${claims}';`);
    await database.exec(`select public.review_verification('${submissionId}', 'reject', 'File does not show the required lift', ''); reset role;`);
    const appealReason = "The image includes the full result sheet; please review it again.";
    await queryAs(userOne, `select public.appeal_verification('${submissionId}', '${appealReason}')`);
    const history = await database.query<{ event_type: string; to_status: string }>(
      `select event_type, to_status from public.verification_events where submission_id = '${submissionId}' order by created_at`,
    );
    expect(history.rows.map((row) => row.to_status)).toEqual(["evidence_submitted", "rejected", "under_appeal"]);
    const status = await queryAs<{ status: string }>(userOne,
      `select status from public.verification_submissions where id = '${submissionId}'`);
    expect(status.rows[0]?.status).toBe("under_appeal");
  });

  it("does not allow claimed or pending results into a verified-only leaderboard", async () => {
    const result = await queryAs<{ count: number }>(userThree,
      "select count(*)::integer as count from public.battle_leaderboard()");
    expect(result.rows[0]?.count).toBe(0);
  });
});
