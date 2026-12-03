import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { VERIFICATION_BUCKET } from "@/lib/verification";

const decisionSchema = z.object({
  submission_id: z.string().uuid(),
  action: z.enum(["approve", "reject", "request_more", "escalate", "revoke"]),
  reason: z.string().trim().min(1).max(2000),
  reviewer_notes: z.string().max(4000).default(""),
});

async function getReviewerClient() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { supabase: null, user: null };
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || user?.app_metadata.role !== "moderator") return { supabase, user: null };
  return { supabase, user };
}

export async function GET(request: Request) {
  const { supabase, user } = await getReviewerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  if (!user) return NextResponse.json({ error: "Потрібні права модератора." }, { status: 403 });
  const status = new URL(request.url).searchParams.get("status") ?? "evidence_submitted";
  const exerciseId = new URL(request.url).searchParams.get("exercise_id");
  const submittedAfter = new URL(request.url).searchParams.get("submitted_after");
  if (!["evidence_submitted", "needs_more_evidence", "under_appeal", "verified", "rejected", "revoked"].includes(status)) {
    return NextResponse.json({ error: "Невідомий статус." }, { status: 400 });
  }
  if (exerciseId && !/^[a-z0-9_-]{2,50}$/.test(exerciseId)) {
    return NextResponse.json({ error: "Невідомий фільтр вправи." }, { status: 400 });
  }
  if (submittedAfter && !z.iso.date().safeParse(submittedAfter).success) {
    return NextResponse.json({ error: "Невірна дата фільтра." }, { status: 400 });
  }
  let query = supabase.from("verification_submissions")
    .select("id,user_id,exercise_id,challenge_id,status,result,unit,reps,performed_on,context,submitted_at,verification_evidence(id,storage_path,file_name,mime_type,size_bytes,sha256,automated_checks,created_at),verification_reviews(id,action,reason,reviewer_notes,created_at),verification_appeals(id,reason,status,created_at)")
    .eq("status", status);
  if (exerciseId) query = query.eq("exercise_id", exerciseId);
  if (submittedAfter) query = query.gte("submitted_at", `${submittedAfter}T00:00:00.000Z`);
  const { data, error } = await query.order("submitted_at", { ascending: true }).limit(100);
  if (error) return NextResponse.json({ error: "Не вдалося завантажити чергу модерації." }, { status: 500 });

  let submissions;
  try {
    submissions = await Promise.all((data ?? []).map(async (submission) => {
      const evidence = await Promise.all((submission.verification_evidence ?? []).map(async (item) => {
        const { data: signed, error: signedError } = await supabase.storage
          .from(VERIFICATION_BUCKET).createSignedUrl(item.storage_path, 120);
        if (signedError) throw signedError;
        return { ...item, signed_url: signed.signedUrl };
      }));
      return { ...submission, verification_evidence: evidence };
    }));
  } catch {
    return NextResponse.json({ error: "Не вдалося надати короткочасний доступ до приватного доказу." }, { status: 500 });
  }
  return NextResponse.json({ submissions });
}

export async function PATCH(request: Request) {
  const { supabase, user } = await getReviewerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  if (!user) return NextResponse.json({ error: "Потрібні права модератора." }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Некоректний формат запиту." }, { status: 400 });
  }
  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Перевір дію та пояснення рішення." }, { status: 400 });
  if (parsed.data.action === "reject" && parsed.data.reason.length < 3) {
    return NextResponse.json({ error: "Для відхилення потрібна конкретна причина." }, { status: 400 });
  }
  const { error } = await supabase.rpc("review_verification", {
    p_submission_id: parsed.data.submission_id,
    p_action: parsed.data.action,
    p_reason: parsed.data.reason,
    p_reviewer_notes: parsed.data.reviewer_notes,
  });
  if (error) return NextResponse.json({ error: "Рішення не застосовано: перевір статус і права доступу." }, { status: 409 });
  return NextResponse.json({ updated: true });
}
