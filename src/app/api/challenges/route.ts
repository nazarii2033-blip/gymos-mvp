import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { challengeInputSchema, challengeResponseSchema } from "@/lib/validation";

async function requireUser() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { supabase: null, userId: null };
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, userId: user?.id ?? null };
}

export async function GET() {
  const { supabase, userId } = await requireUser();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  if (!userId) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });

  const { data: memberships, error } = await supabase.from("challenge_participants")
    .select("challenge_id,user_id,status,invited_by,challenges(id,created_by,kind,title,description,starts_at,ends_at,target_workouts,exercise_id,baseline_kg,target_kg,status,verification_standard)")
    .eq("user_id", userId).neq("status", "rejected").order("created_at", { ascending: false }).limit(50);
  if (error) return NextResponse.json({ error: "Не вдалося завантажити батли." }, { status: 500 });

  const challenges = [];
  for (const membership of memberships ?? []) {
    const challenge = Array.isArray(membership.challenges) ? membership.challenges[0] : membership.challenges;
    if (!challenge) continue;
    const { data: progress, error: progressError } = await supabase.rpc("challenge_progress", { p_challenge_id: challenge.id });
    if (progressError) return NextResponse.json({ error: "Не вдалося завантажити рахунок батлу." }, { status: 500 });
    let verificationPending = false;
    if (challenge.verification_standard === "verified_only" && new Date(challenge.ends_at).getTime() < Date.now()) {
      const { data: pending, error: pendingError } = await supabase.rpc("challenge_verification_pending", {
        p_challenge_id: challenge.id,
      });
      if (pendingError) return NextResponse.json({ error: "Не вдалося перевірити незавершені подання батлу." }, { status: 500 });
      verificationPending = pending === true;
    }
    challenges.push({
      ...challenge,
      verificationPending,
      status: challenge.status === "active" && new Date(challenge.ends_at).getTime() < Date.now() && !verificationPending
        ? "completed"
        : challenge.status,
      myStatus: membership.status,
      participants: progress ?? [],
    });
  }
  return NextResponse.json({ challenges });
}

export async function POST(request: Request) {
  const { supabase, userId } = await requireUser();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  if (!userId) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Некоректний запит." }, { status: 400 }); }
  const parsed = challengeInputSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Перевір дані батлу." }, { status: 400 });

  const input = parsed.data;
  const payload = {
    kind: input.kind,
    title: input.title,
    description: input.description,
    starts_at: input.startsAt,
    ends_at: input.endsAt,
    opponent_id: input.opponentId,
    target_workouts: input.kind === "workouts" ? input.targetWorkouts : null,
    exercise_id: input.kind === "exercise" ? input.exerciseId : null,
    baseline_kg: input.kind === "exercise" ? input.baselineKg : null,
    target_kg: input.kind === "exercise" ? input.targetKg : null,
    verification_standard: input.verificationStandard,
  };
  const { data, error } = await supabase.rpc("create_friend_challenge", { challenge_payload: payload });
  if (error) return NextResponse.json({ error: "Не вдалося створити батл. Перевір, чи ви друзі та ціль безпечна." }, { status: 400 });
  return NextResponse.json({ id: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const { supabase, userId } = await requireUser();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  if (!userId) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Некоректний запит." }, { status: 400 }); }
  const parsed = challengeResponseSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Некоректна відповідь на запрошення." }, { status: 400 });

  const { error } = await supabase.rpc("respond_to_challenge", {
    p_challenge_id: parsed.data.challengeId,
    p_status: parsed.data.action === "accept" ? "accepted" : "rejected",
  });
  if (error) return NextResponse.json({ error: "Запрошення не знайдено або вже опрацьовано." }, { status: 409 });
  return NextResponse.json({ updated: true });
}

export async function DELETE(request: Request) {
  const { supabase, userId } = await requireUser();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  if (!userId) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Не вказано батл." }, { status: 400 });
  const { error } = await supabase.rpc("cancel_friend_challenge", { p_challenge_id: id });
  if (error) return NextResponse.json({ error: "Не вдалося скасувати батл." }, { status: 409 });
  return NextResponse.json({ cancelled: true });
}
