# GYMOS

Ukrainian-first social fitness MVP. Train hard. Prove it.

## What Works

- Ukrainian landing, responsive app navigation, sign-in and registration screens.
- Supabase email/password authentication, email callback, profile creation trigger, profile edits and sign-out.
- Workout drafts, exercise search, set editing/reordering, bodyweight exercises, RPE, rest timer, validation, persistent account saves and deletion.
- Local demo mode with clearly labeled sample users and workouts. Demo state stays in the current browser and is never sent to Supabase.
- Progress history, chart, weekly volume/counts, and PRs based on the heaviest completed weighted set. This is a user-reported log, not a certified lift or estimated 1RM.
- Username search, friend requests, friend-only weekly workout leaderboard, privacy-aware profiles, profile blocking, and two battle types with friend invitations and server-computed scores.
- All-time battle leaderboard with win/tie/loss points, plus shareable battle-result and achievement PNG cards. Web Share is used where available, with a download fallback; there is no direct TikTok or Instagram publishing.
- Private result-verification submissions with self-reported, pending, verified, rejected, appeal, and revoked states; manual moderator review; private evidence storage; and verified-only strength exercise battles.
- PostgreSQL schema, auth profile trigger, transactional workout/challenge functions, seeded exercise library, and RLS for user-owned data.
- Vitest unit tests and PGlite migration/RLS tests.

## Requirements

- Node.js 20.9 or newer (Node 24 LTS is recommended).
- npm.
- A Supabase project for real accounts and persistent multi-user data. The demo works without one.

## Run The Demo

From this folder:

```powershell
npm ci
npm run dev
```

Open `http://localhost:3000` for the landing page, or `http://localhost:3000/app?demo=1` for sample workouts, PRs, friends, and active challenges. Demo changes are stored in that browser only. Use **Очистити локальні дані** to reset them.

## Configure Supabase

1. Create a Supabase project and open **Project Settings → API**. Copy the Project URL and the publishable/anon key.
2. Create a local env file:

	```powershell
	Copy-Item .env.example .env.local
	```

3. Put the values into `.env.local`:

	```dotenv
	NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
	NEXT_PUBLIC_SUPABASE_ANON_KEY=your-publishable-or-anon-key
	```

	These are the public client credentials protected by RLS. Never put a service-role key in a `NEXT_PUBLIC_*` variable or in this app.

4. Apply all SQL files in `supabase/migrations` in filename order. Beginner option: open the Supabase Dashboard **SQL Editor**, paste and run each migration once, starting with `202610190001_gymos_core.sql`. CLI option, from this folder, after installing/using the Supabase CLI and logging in:

	```powershell
	npx supabase login
	npx supabase link --project-ref YOUR_PROJECT_REF
	npx supabase db push
	```

	The migrations create the tables, indexes, RLS policies, auth trigger/functions, and eight starter exercises. They are tracked for repeatable CLI deployment; do not rerun migrations manually in the SQL Editor after applying them.

5. In Supabase **Authentication → URL Configuration**, set the site URL to `http://localhost:3000` and add `http://localhost:3000/auth/callback` to redirect URLs. For production, add your deployed origin and its `/auth/callback` URL too.
6. Email confirmation is enabled in `supabase/config.toml`. For production, configure a trusted SMTP provider in Supabase. For a quick local-only test, you can turn off **Confirm email** in Supabase Auth; the UI explains the confirmation step when it is enabled.
7. Restart `npm run dev`, open `/auth`, and register. A database trigger creates a private profile with a unique username fallback. Workout and social API routes verify the session on the server; PostgreSQL RLS remains the authorization boundary.

### Result verification

The `/verification` screen is available to signed-in users. Ordinary workout logging still needs no evidence. A result submitted without a file is stored as `claimed` and remains self-reported; it is never promoted automatically. Evidence submissions are `evidence_submitted` until an authorized human reviewer decides. Decisions, reasons, timestamps, appeals, and revocations remain in an audit history.

The first version accepts JPEG, PNG, WebP, and PDF files up to 10 MiB. Set `VERIFICATION_MAX_EVIDENCE_BYTES` to a smaller positive byte limit if desired; Supabase Storage enforces the 10 MiB ceiling. The server checks the declared type against the file extension and basic file signature, computes SHA-256, blocks the same account from reusing an exact file, and flags exact matches across accounts for human review. A hash match does not prove that an event occurred or that a claimed load is accurate. Video, duration checks, OCR, computer vision, competition-provider integrations, and automated approvals are not implemented. The manual review method means a moderator reviewed the submitted documentation; it does not claim technical judging of every lift phase.

Evidence is stored in the private `verification-evidence` Supabase Storage bucket created by the migration. Row Level Security restricts access to the owner and moderators. The moderation API returns signed evidence URLs only to moderators, valid for two minutes. Evidence is never publicly displayed. The submitter must consent before a file is uploaded. Moderators are users whose trusted Supabase `app_metadata.role` is exactly `moderator`; grant or remove that claim only through a privileged Supabase Dashboard/admin workflow, never through client-editable `user_metadata`. After changing the claim, the moderator must refresh their auth session. The moderation screen is at `/moderation/verification`.

An exercise battle can be created as `casual` (the existing self-reported workout-log rules) or `verified_only`. Verified-only battles are limited to strength exercises and require a single-repetition submission with evidence attached before the battle deadline. Only a moderator-approved result enters its score; pending or appealed submissions prevent the finished battle from appearing in the battle leaderboard. Rejected or revoked results do not score. The approved method and reviewer are recorded. Verified-only is not a claim of formal powerlifting judging or a trusted competition-provider integration.

Raw files do not have an automated retention/purge job yet. Operators must handle evidence deletion requests and remove expired/private Storage objects under the deployment's retention policy. Deleting an Auth user cascades verification metadata, but does not automatically remove objects from Supabase Storage; include object cleanup in the admin deletion workflow.

## Checks

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

`npm test` runs pure domain tests and applies every SQL migration to embedded PostgreSQL. It checks workout isolation, battle scoring, verification file validation, private evidence RLS, duplicate handling, reviewer authorization/audit decisions, appeals, late submissions, revocation, and verified-only leaderboard eligibility. It does not replace an end-to-end test against a configured Supabase project or real Supabase Storage.

## Database Notes

- `profiles`: public username/display name and privacy settings; email is only in Supabase Auth.
- `workouts`, `workout_exercises`, `workout_sets`: private owner-scoped logs. `save_workout(jsonb)` replaces a completed workout and its children atomically and rejects a workout ID owned by another account.
- `friend_requests`, `friendships`, `profile_blocks`: request lifecycle, normalized friendship pair, and blocks that remove friendships/cancel pending requests.
- `challenges`, `challenge_participants`: at most two invited friends per battle through the RPC; accepting locks the rules. Workout battles score `min(100, completed eligible workouts / target × 100)`. Exercise battles score improvement from baseline to target, capped at 100%. Equal scores are ties. Table mutations use authenticated RPCs; RLS only exposes battles and scores to participants.
- `verification_submissions`, `verification_evidence`, `verification_reviews`, `verification_events`, `verification_appeals`: owner-scoped submissions and private evidence metadata, immutable decision/audit history, appeal records, and reviewer-only notes. State transitions are performed by permission-checked RPCs; direct client mutations are revoked.
- `account_deletion_requests`: private pending requests protected by RLS. An operator must delete the Auth user to complete deletion; this avoids exposing an admin key to the browser.
- `challenge_progress`, `battle_leaderboard`, `friends_weekly_leaderboard`, and `public_profile_summary` return only participant progress or permitted aggregates. The battle leaderboard is limited to completed battles visible to the caller and scores wins/ties/losses as 3/1/0 points. These functions do not return email or private workout detail.

## Deploy To Vercel

1. Push this project to a Git provider and import it into Vercel.
2. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in Vercel **Project Settings → Environment Variables** for Production and Preview as appropriate.
3. Apply the migration to the linked Supabase project with `npx supabase db push` (or run it once in SQL Editor).
4. Add the production domain and `https://YOUR_DOMAIN/auth/callback` to Supabase Auth redirect URLs.
5. Deploy. Build command: `npm run build`; output is managed by Next.js/Vercel.

For another Node host, use `npm ci`, `npm run build`, then `npm start` with the same environment variables.

## Known Limitations

- Without Supabase credentials, the app is a complete browser-local demo, not multi-user persistence. Demo profiles and scores are explicitly sample data.
- The profile editor currently has no avatar upload. The private verification-evidence bucket is configured separately by its migration.
- Account deletion is recorded as a request and needs an operator/admin workflow to delete the Supabase Auth user and acknowledge completion.
- Email delivery depends on Supabase SMTP configuration. No push/email notification system is included.
- There is no PWA/service-worker installation, direct TikTok/Instagram publishing, automated lift judging or competition-provider integration, or workout edit UI after completion. Completed workouts can be deleted and re-logged.
- Blocking is available from a visible profile; a blocked-profile management/unblock screen is not included yet.
- Social comparisons are limited to friend-only weekly workout counts and battle points from completed battles visible to the current user; all logs are self-reported.
- `npm audit --omit=dev` reports no production advisories. The full audit currently reports five high-severity issues in Next's development ESLint/glob dependency chain (`braces` through `fast-glob`). No compatible patched `braces` release is available in the current registry; npm's suggested forced fix downgrades `eslint-config-next` to Next 14 and is intentionally not applied. Recheck this chain when upstream publishes a compatible fix.

## Next Steps

1. Add Supabase-backed end-to-end tests for signup confirmation, friendship lifecycle, challenge acceptance/rules lock, and account data deletion.
2. Add avatar uploads with private/public bucket policies and a blocked-user management screen.
3. Add workout edit support, server pagination, and a small notification inbox for invitations.
4. Evaluate installable PWA support after the live account flows are stable.
