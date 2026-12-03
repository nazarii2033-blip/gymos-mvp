import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { validateEvidenceFile, VERIFICATION_BUCKET, type ValidatedEvidence } from "@/lib/verification";

const submissionSchema = z.object({
  exercise_id: z.string().regex(/^[a-z0-9_-]{2,50}$/),
  challenge_id: z.string().uuid().optional().or(z.literal("")),
  category: z.enum(["personal", "verified_competition"]),
  result: z.coerce.number().positive().max(1000),
  unit: z.enum(["kg", "lb"]),
  reps: z.coerce.number().int().min(1).max(1000),
  performed_on: z.iso.date(),
  context: z.string().max(1000).default(""),
  evidence_consent: z.preprocess((value) => value === "on" || value === true, z.boolean()).default(false),
});

const appealSchema = z.object({
  action: z.literal("appeal"),
  submission_id: z.string().uuid(),
  reason: z.string().trim().min(10).max(2000),
});

async function getAuthenticatedClient() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { supabase: null, user: null };
  const { data: { user }, error } = await supabase.auth.getUser();
  return { supabase, user: error ? null : user };
}

async function uploadEvidence(
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>,
  userId: string,
  submissionId: string,
  file: File,
) {
  const evidence = validateEvidenceFile(file, new Uint8Array(await file.arrayBuffer()));
  const path = `${userId}/${submissionId}/${crypto.randomUUID()}-${evidence.fileName}`;
  const { error } = await supabase.storage.from(VERIFICATION_BUCKET).upload(path, evidence.bytes, {
    contentType: evidence.mimeType,
    upsert: false,
  });
  if (error) throw new Error("Не вдалося безпечно завантажити доказ.");
  return { ...evidence, path };
}

async function removeUploadedEvidence(
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>,
  path: string,
) {
  const { error } = await supabase.storage.from(VERIFICATION_BUCKET).remove([path]);
  if (error) console.error("Verification evidence cleanup failed", { path, message: error.message });
}

export async function GET() {
  const { supabase, user } = await getAuthenticatedClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  if (!user) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });

  const { data, error } = await supabase.from("verification_submissions")
    .select("id,exercise_id,challenge_id,status,result,unit,reps,performed_on,context,verification_method,decision_reason,submitted_at,verified_at,verification_evidence(id,mime_type,size_bytes,created_at)")
    .eq("user_id", user.id)
    .order("submitted_at", { ascending: false })
    .limit(50);
  if (error) return NextResponse.json({ error: "Не вдалося завантажити подання." }, { status: 500 });
  return NextResponse.json({ submissions: data ?? [] });
}

export async function POST(request: Request) {
  const { supabase, user } = await getAuthenticatedClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  if (!user) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Некоректний формат запиту." }, { status: 400 });
  }
  const parsed = submissionSchema.safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Перевір дані результату." }, { status: 400 });
  }
  const fileValue = form.get("evidence");
  const file = fileValue instanceof File && fileValue.size > 0 ? fileValue : null;
  if (fileValue !== null && !(fileValue instanceof File)) {
    return NextResponse.json({ error: "Некоректний файл доказу." }, { status: 400 });
  }
  if (parsed.data.category === "verified_competition" && !file) {
    return NextResponse.json({ error: "Для змагання з перевіреними результатами потрібен доказ." }, { status: 400 });
  }
  if (file && !parsed.data.evidence_consent) {
    return NextResponse.json({ error: "Потрібна згода на приватне зберігання та розгляд доказу." }, { status: 400 });
  }

  const submissionId = crypto.randomUUID();
  let evidence: (ValidatedEvidence & { path: string }) | null = null;
  try {
    if (file) evidence = await uploadEvidence(supabase, user.id, submissionId, file);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не вдалося перевірити файл." }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("submit_verification", {
    p_payload: {
      ...parsed.data,
      submission_id: submissionId,
      challenge_id: parsed.data.challenge_id || null,
      storage_path: evidence?.path ?? null,
      sha256: evidence?.sha256 ?? null,
      file_name: evidence?.fileName ?? null,
      mime_type: evidence?.mimeType ?? null,
      size_bytes: evidence?.sizeBytes ?? null,
      automated_checks: evidence?.checks ?? {},
    },
  });
  if (error) {
    if (evidence) await removeUploadedEvidence(supabase, evidence.path);
    const duplicate = error.code === "23505";
    return NextResponse.json({
      error: duplicate ? "Цей самий файл уже було подано як доказ." : "Не вдалося зареєструвати подання. Перевір дату та правила батлу.",
    }, { status: duplicate ? 409 : 400 });
  }
  return NextResponse.json({ id: data, status: evidence ? "evidence_submitted" : "claimed" }, { status: 201 });
}

export async function PATCH(request: Request) {
  const { supabase, user } = await getAuthenticatedClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  if (!user) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    let form: FormData;
    try { form = await request.formData(); } catch {
      return NextResponse.json({ error: "Некоректний формат запиту." }, { status: 400 });
    }
    const submissionId = z.string().uuid().safeParse(form.get("submission_id"));
    const file = form.get("evidence");
    if (!submissionId.success || !(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: "Вкажи подання та файл додаткового доказу." }, { status: 400 });
    }
    let evidence: ValidatedEvidence & { path: string };
    try { evidence = await uploadEvidence(supabase, user.id, submissionId.data, file); } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Не вдалося перевірити файл." }, { status: 400 });
    }
    const { error } = await supabase.rpc("add_verification_evidence", {
      p_payload: {
        submission_id: submissionId.data,
        storage_path: evidence.path,
        sha256: evidence.sha256,
        file_name: evidence.fileName,
        mime_type: evidence.mimeType,
        size_bytes: evidence.sizeBytes,
        automated_checks: evidence.checks,
      },
    });
    if (error) {
      await removeUploadedEvidence(supabase, evidence.path);
      return NextResponse.json({ error: error.code === "23505" ? "Цей файл уже було подано." : "Подання не очікує додаткових доказів." }, { status: error.code === "23505" ? 409 : 409 });
    }
    return NextResponse.json({ updated: true });
  }

  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Некоректний формат запиту." }, { status: 400 });
  }
  const parsed = appealSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Вкажи причину апеляції (щонайменше 10 символів)." }, { status: 400 });
  const { data, error } = await supabase.rpc("appeal_verification", {
    p_submission_id: parsed.data.submission_id,
    p_reason: parsed.data.reason,
  });
  if (error) return NextResponse.json({ error: "Це подання не можна оскаржити." }, { status: 409 });
  return NextResponse.json({ appealId: data }, { status: 201 });
}
