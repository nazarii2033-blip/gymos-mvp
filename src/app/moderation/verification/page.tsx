"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, ShieldAlert, X } from "lucide-react";
import { EXERCISES } from "@/lib/demo";

type Review = { id: string; action: string; reason: string; reviewer_notes: string; created_at: string };
type Appeal = { id: string; reason: string; status: string; created_at: string };
type ExerciseOption = { id: string; name_uk: string; muscle_group: string; bodyweight: boolean };
type Evidence = {
  id: string; mime_type: string; size_bytes: number; file_name: string;
  sha256: string; signed_url: string; automated_checks: Record<string, unknown>;
};
type Submission = {
  id: string; user_id: string; exercise_id: string; challenge_id: string | null;
  status: string; result: number | string; unit: string; reps: number;
  performed_on: string; context: string; submitted_at: string;
  verification_evidence: Evidence[]; verification_reviews: Review[]; verification_appeals: Appeal[];
};

const QUEUE_STATUSES = ["evidence_submitted", "needs_more_evidence", "under_appeal", "verified", "rejected", "revoked"];
const LABELS: Record<string, string> = {
  evidence_submitted: "Очікує перевірки",
  needs_more_evidence: "Потрібні додаткові докази",
  under_appeal: "Апеляції",
  verified: "Перевірено",
  rejected: "Відхилено",
  revoked: "Відкликано",
};

export default function VerificationModerationPage() {
  const [status, setStatus] = useState("evidence_submitted");
  const [exerciseId, setExerciseId] = useState("");
  const [submittedAfter, setSubmittedAfter] = useState("");
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [exerciseOptions, setExerciseOptions] = useState<ExerciseOption[]>(
    EXERCISES.map(({ id, name, muscle, bodyweight }) => ({
      id, name_uk: name, muscle_group: muscle, bodyweight,
    })),
  );
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const query = new URLSearchParams({ status });
    if (exerciseId) query.set("exercise_id", exerciseId);
    if (submittedAfter) query.set("submitted_after", submittedAfter);
    let response: Response;
    let exerciseResponse: Response;
    try {
      [response, exerciseResponse] = await Promise.all([
        fetch(`/api/moderation/verification?${query}`),
        fetch("/api/exercises"),
      ]);
    } catch {
      setLoading(false);
      setMessage("Не вдалося з’єднатися із сервером.");
      return;
    }
    const body = await response.json() as { error?: string; submissions?: Submission[] };
    if (exerciseResponse.ok) {
      const exerciseData = await exerciseResponse.json() as { exercises: ExerciseOption[] };
      setExerciseOptions(exerciseData.exercises);
    }
    setLoading(false);
    if (response.status === 403 || response.status === 401) {
      setForbidden(true);
      setMessage(body.error ?? "Потрібні права модератора.");
      return;
    }
    if (!response.ok) {
      setMessage(body.error ?? "Не вдалося завантажити чергу.");
      return;
    }
    setForbidden(false);
    setSubmissions(body.submissions ?? []);
    setMessage("");
  }, [status, exerciseId, submittedAfter]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function decide(submissionId: string, action: string) {
    setBusyId(submissionId);
    const response = await fetch("/api/moderation/verification", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        submission_id: submissionId,
        action,
        reason: reasons[submissionId] ?? "",
        reviewer_notes: notes[submissionId] ?? "",
      }),
    });
    const body = await response.json() as { error?: string };
    setBusyId("");
    if (!response.ok) {
      setMessage(body.error ?? "Не вдалося записати рішення.");
      return;
    }
    setMessage("Рішення збережено в журналі аудиту.");
    await load();
  }

  return <main className="verification-page">
    <header className="verification-header"><Link className="brand-lockup" href="/app"><span className="brand-symbol">G</span><span className="brand-word">GYMOS</span><span className="brand-period">.</span></Link><Link className="text-button" href="/verification">Мої подання</Link></header>
    <div className="verification-content">
      <div className="verification-title"><p className="eyebrow">ОБМЕЖЕНИЙ ДОСТУП</p><h1>Модерація доказів</h1><p>Доступ надається лише через довірену роль moderator в Supabase app_metadata. Кожне рішення має причину та записується в журнал.</p></div>
      <section className="panel verification-policy"><ShieldAlert size={19} /><div><strong>Ручна перевірка, без автоматичного схвалення</strong><p>Сигнатура та SHA-256 допомагають перевірити файл і виявити точні дублікати, але не підтверджують справжність виконання чи точну вагу. Оцінюй видимість, варіант вправи та описані правила. Не відхиляй лише через незвично високий результат.</p></div></section>
      {message && <p className="verification-message" role="status">{message}</p>}
      {forbidden ? <section className="panel verification-empty"><h2>Доступ заборонено</h2><p>Потрібна роль moderator у захищеному app_metadata користувача Supabase. Звичайні користувачі не можуть самі призначити собі цю роль.</p></section> : <>
        <div className="moderation-filters">
          <label className="form-field"><span>Статус</span><select value={status} onChange={(event) => setStatus(event.target.value)}>{QUEUE_STATUSES.map((item) => <option key={item} value={item}>{LABELS[item]}</option>)}</select></label>
          <label className="form-field"><span>Вправа</span><select value={exerciseId} onChange={(event) => setExerciseId(event.target.value)}><option value="">Усі вправи</option>{exerciseOptions.map((exercise) => <option key={exercise.id} value={exercise.id}>{exercise.name_uk}</option>)}</select></label>
          <label className="form-field"><span>Подано від</span><input type="date" value={submittedAfter} onChange={(event) => setSubmittedAfter(event.target.value)} /></label>
        </div>
        {loading ? <p className="quiet-empty">Завантаження черги…</p> : submissions.length === 0 ? <section className="panel verification-empty"><h2>У цій черзі порожньо</h2><p>Нові докази та апеляції з&apos;являться тут після подання.</p></section> : submissions.map((submission) => <article className="panel moderation-card" key={submission.id}>
          <div className="verification-submission-heading"><div><p className="eyebrow">ПОДАННЯ · {submission.id.slice(0, 8)}</p><strong>{exerciseOptions.find((exercise) => exercise.id === submission.exercise_id)?.name_uk ?? submission.exercise_id} · {submission.result} {submission.unit} × {submission.reps}</strong></div><span className={`verification-status verification-${submission.status}`}>{LABELS[submission.status]}</span></div>
          <p>Користувач {submission.user_id.slice(0, 8)} · {submission.performed_on} · подано {new Date(submission.submitted_at).toLocaleString("uk-UA")}</p>
          {submission.challenge_id && <p>Батл: {submission.challenge_id} · правила можна перевірити у відповідному батлі.</p>}
          {submission.context && <blockquote>{submission.context}</blockquote>}
          {submission.verification_appeals.map((appeal) => <blockquote key={appeal.id}>Причина апеляції: {appeal.reason}</blockquote>)}
          <div className="moderation-evidence">{submission.verification_evidence.map((evidence) => <div className="moderation-evidence-item" key={evidence.id}>
            {evidence.mime_type.startsWith("image/") ? <a href={evidence.signed_url} target="_blank" rel="noreferrer"><Image src={evidence.signed_url} width={240} height={260} unoptimized alt={`Приватний доказ ${evidence.file_name}`} /></a> : <a className="button button-secondary button-small" href={evidence.signed_url} target="_blank" rel="noreferrer">{evidence.file_name}<ExternalLink size={14} /></a>}
            <small>{evidence.mime_type} · {(evidence.size_bytes / 1024).toFixed(0)} КБ · SHA-256 {evidence.sha256.slice(0, 16)}…</small>
            <small>Автоматична перевірка: сигнатура файлу відповідає заявленому формату; це не підтверджує подію.</small>
            {Number(evidence.automated_checks.matching_file_count ?? 0) > 0 && <small className="verification-duplicate-warning">Такий самий файл зустрічався раніше ({String(evidence.automated_checks.matching_file_count)} збігів). Хеш показує лише ідентичність файлу, не достовірність події.</small>}
          </div>)}</div>
          {submission.verification_reviews.length > 0 && <details className="verification-review-history"><summary>Попередні рішення ({submission.verification_reviews.length})</summary>{submission.verification_reviews.map((review) => <p key={review.id}>{review.action} · {review.reason} · {new Date(review.created_at).toLocaleString("uk-UA")}</p>)}</details>}
          {["evidence_submitted", "needs_more_evidence", "under_appeal", "verified"].includes(submission.status) && <div className="moderation-actions">
            <label className="form-field"><span>{submission.status === "verified" ? "Причина відкликання" : "Причина / повідомлення користувачу (обов&apos;язково)"}</span><textarea value={reasons[submission.id] ?? ""} onChange={(event) => setReasons((current) => ({ ...current, [submission.id]: event.target.value }))} maxLength={2000} rows={2} required /></label>
            <label className="form-field"><span>Внутрішня нотатка модератора (не видима користувачу)</span><textarea value={notes[submission.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [submission.id]: event.target.value }))} maxLength={4000} rows={2} /></label>
            <div className="moderation-buttons">
              {submission.status !== "verified" && <button className="button button-primary button-small" onClick={() => void decide(submission.id, "approve")} disabled={Boolean(busyId) || !reasons[submission.id]?.trim()}><Check size={15} /> Схвалити як ручну перевірку</button>}
              {submission.status !== "verified" && <button className="button button-secondary button-small" onClick={() => void decide(submission.id, "request_more")} disabled={Boolean(busyId) || !reasons[submission.id]?.trim()}>Попросити ще докази</button>}
              {submission.status !== "verified" && <button className="button button-quiet button-small" onClick={() => void decide(submission.id, "reject")} disabled={Boolean(busyId) || !reasons[submission.id]?.trim()}><X size={15} /> Відхилити</button>}
              {submission.status === "verified" && <button className="button button-quiet button-small" onClick={() => void decide(submission.id, "revoke")} disabled={Boolean(busyId) || !reasons[submission.id]?.trim()}>Відкликати перевірку</button>}
              {submission.status !== "under_appeal" && submission.status !== "verified" && <button className="button button-quiet button-small" onClick={() => void decide(submission.id, "escalate")} disabled={Boolean(busyId) || !reasons[submission.id]?.trim()}>Передати іншому модератору</button>}
            </div>
          </div>}
        </article>)}
      </>}
    </div>
  </main>;
}
