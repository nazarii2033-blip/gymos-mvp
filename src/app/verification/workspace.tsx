"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck, Upload } from "lucide-react";
import { EXERCISES } from "@/lib/demo";

type Submission = {
  id: string;
  exercise_id: string;
  challenge_id: string | null;
  status: string;
  result: number | string;
  unit: "kg" | "lb";
  reps: number;
  performed_on: string;
  context: string;
  verification_method: string | null;
  decision_reason: string | null;
  submitted_at: string;
  verified_at: string | null;
  verification_evidence: Array<{ id: string; mime_type: string; size_bytes: number; created_at: string }>;
};

type Challenge = {
  id: string;
  title: string;
  exercise_id: string | null;
  verification_standard: "casual" | "verified_only";
  status: string;
};
type ExerciseOption = { id: string; name_uk: string; bodyweight: boolean };

const STATUS_LABELS: Record<string, string> = {
  claimed: "Самостійно заявлено · не перевірено",
  evidence_submitted: "Доказ подано · очікує модерації",
  verified: "Перевірено модератором",
  rejected: "Відхилено",
  needs_more_evidence: "Потрібен додатковий доказ",
  under_appeal: "Апеляція на розгляді",
  revoked: "Підтвердження відкликано",
};

export default function VerificationWorkspace() {
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [exerciseOptions, setExerciseOptions] = useState<ExerciseOption[]>(
    EXERCISES.map(({ id, name, bodyweight }) => ({ id, name_uk: name, bodyweight })),
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [today, setToday] = useState("");
  const [message, setMessage] = useState("");
  const [appealReasons, setAppealReasons] = useState<Record<string, string>>({});
  const [extraEvidence, setExtraEvidence] = useState<Record<string, File | undefined>>({});
  const [preview, setPreview] = useState({
    exercise_id: "bench", result: "80", unit: "kg", reps: "1",
    performed_on: "", category: "personal", challenge_id: "",
  });
  const [evidenceName, setEvidenceName] = useState("");

  async function refresh() {
    let submissionResponse: Response;
    let battleResponse: Response;
    let exerciseResponse: Response;
    try {
      [submissionResponse, battleResponse, exerciseResponse] = await Promise.all([
        fetch("/api/verification"),
        fetch("/api/challenges"),
        fetch("/api/exercises"),
      ]);
    } catch {
      setMessage("Не вдалося з’єднатися із сервером. Спробуй оновити сторінку.");
      setLoading(false);
      return;
    }
    if (exerciseResponse.ok) {
      const exerciseData = await exerciseResponse.json() as { exercises: ExerciseOption[] };
      setExerciseOptions(exerciseData.exercises);
    } else {
      setMessage("Не вдалося оновити каталог вправ; показано стандартний список.");
    }
    if (submissionResponse.status === 401) {
      setMessage("Увійди в акаунт, щоб подати або переглянути результати.");
      setLoading(false);
      return;
    }
    if (!submissionResponse.ok) {
      const body = await submissionResponse.json() as { error?: string };
      setMessage(body.error ?? "Не вдалося завантажити результати.");
      setLoading(false);
      return;
    }
    const data = await submissionResponse.json() as { submissions: Submission[] };
    setSubmissions(data.submissions);
    if (battleResponse.ok) {
      const battleData = await battleResponse.json() as { challenges: Challenge[] };
      setChallenges(battleData.challenges.filter((challenge) =>
        challenge.status === "active" && challenge.verification_standard === "verified_only",
      ));
    }
    setLoading(false);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const currentDate = new Date().toISOString().slice(0, 10);
      setToday(currentDate);
      setPreview((current) => ({ ...current, performed_on: currentDate }));
      void refresh();
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const response = await fetch("/api/verification", { method: "POST", body: new FormData(event.currentTarget) });
    const body = await response.json() as { error?: string; status?: string };
    setBusy(false);
    if (!response.ok) {
      setMessage(body.error ?? "Не вдалося надіслати результат.");
      return;
    }
    setMessage(body.status === "claimed" ? "Результат збережено як самостійно заявлений; він не вважається перевіреним." : "Доказ подано приватно. Результат очікує ручної перевірки.");
    event.currentTarget.reset();
    setPreview({
      exercise_id: "bench", result: "80", unit: "kg", reps: "1",
      performed_on: today, category: "personal", challenge_id: "",
    });
    setEvidenceName("");
    await refresh();
  }

  async function addEvidence(event: FormEvent<HTMLFormElement>, submissionId: string) {
    event.preventDefault();
    setBusy(true);
    const form = new FormData();
    form.set("submission_id", submissionId);
    const file = extraEvidence[submissionId];
    if (file) form.set("evidence", file);
    const response = await fetch("/api/verification", { method: "PATCH", body: form });
    const body = await response.json() as { error?: string };
    setBusy(false);
    if (!response.ok) {
      setMessage(body.error ?? "Не вдалося додати доказ.");
      return;
    }
    setMessage("Додатковий доказ передано модератору.");
    setExtraEvidence((current) => ({ ...current, [submissionId]: undefined }));
    await refresh();
  }

  async function appeal(submissionId: string) {
    const reason = appealReasons[submissionId] ?? "";
    const response = await fetch("/api/verification", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "appeal", submission_id: submissionId, reason }),
    });
    const body = await response.json() as { error?: string };
    if (!response.ok) {
      setMessage(body.error ?? "Не вдалося подати апеляцію.");
      return;
    }
    setMessage("Апеляцію зареєстровано.");
    await refresh();
  }

  return <div className="verification-content">
    <div className="verification-title"><p className="eyebrow">GYMOS · ЧЕСНІ РЕЗУЛЬТАТИ</p><h1>Подання на перевірку</h1><p>Звичайні тренування не потребують відео. Тут можна зберегти заявлений результат або подати доказ для ручної перевірки.</p></div>
    {message && <p className="verification-message" role="status">{message}{message.includes("Увійди") && <> <Link href="/auth">Увійти</Link></>}</p>}
    <section className="panel verification-policy"><ShieldCheck size={19} /><div><strong>Приватність і межі перевірки</strong><p>Докази приватні за замовчуванням. Їх бачите ви та уповноважені модератори. GYMOS не визначає точну вагу чи достовірність підйому з фото автоматично. Фото/скан: JPEG, PNG, WebP або PDF, до 10 МБ. Відео наразі не підтримується.</p><p>Подання не публікується і не використовується в verified-only батлі, доки його не схвалить модератор. Не додавайте зайві персональні дані чи геолокацію.</p></div></section>
    <form className="panel verification-form" onSubmit={submit} onChange={(event) => {
      const data = new FormData(event.currentTarget);
      setPreview({
        exercise_id: String(data.get("exercise_id") ?? "bench"),
        result: String(data.get("result") ?? "80"),
        unit: String(data.get("unit") ?? "kg"),
        reps: String(data.get("reps") ?? "1"),
        performed_on: String(data.get("performed_on") ?? ""),
        category: String(data.get("category") ?? "personal"),
        challenge_id: String(data.get("challenge_id") ?? ""),
      });
    }}>
      <h2>Результат</h2>
      <div className="form-grid">
        <label className="form-field"><span>Вправа</span><select name="exercise_id" defaultValue="bench" required>{exerciseOptions.map((exercise) => <option key={exercise.id} value={exercise.id}>{exercise.name_uk}</option>)}</select></label>
        <label className="form-field"><span>Категорія</span><select name="category" defaultValue="personal"><option value="personal">Особистий результат</option><option value="verified_competition">Verified-змагання (потрібен доказ)</option></select></label>
        <label className="form-field"><span>Вага</span><input name="result" type="number" min="0.01" max="1000" step="0.01" defaultValue="80" required /></label>
        <label className="form-field"><span>Одиниця</span><select name="unit" defaultValue="kg"><option value="kg">кг</option><option value="lb">lb</option></select></label>
        <label className="form-field"><span>Повторення</span><input name="reps" type="number" min="1" max="1000" defaultValue="1" required /></label>
        <label className="form-field"><span>Дата виконання</span><input name="performed_on" type="date" max={today} value={preview.performed_on} onChange={(event) => setPreview((current) => ({ ...current, performed_on: event.target.value }))} required /></label>
        <label className="form-field"><span>Батл (за бажанням)</span><select name="challenge_id" defaultValue=""><option value="">Не прив&apos;язувати</option>{challenges.map((challenge) => <option value={challenge.id} key={challenge.id}>{challenge.title}</option>)}</select></label>
        <label className="form-field verification-file"><span>Доказ (необов&apos;язково для особистого запису)</span><input name="evidence" type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf" onChange={(event) => setEvidenceName(event.target.files?.[0]?.name ?? "")} /><small>JPEG, PNG, WebP або PDF · до 10 МБ. Завантаження починається лише після підтвердження форми; доступ приватний.</small></label>
        <label className="form-field verification-context"><span>Контекст та варіант вправи</span><textarea name="context" maxLength={1000} rows={3} placeholder="Наприклад: жим штанги, пауза, обладнання..." /></label>
      </div>
      <div className="verification-review-preview"><strong>Перегляд перед надсиланням</strong><p>{exerciseOptions.find((exercise) => exercise.id === preview.exercise_id)?.name_uk ?? preview.exercise_id} · {preview.result || "—"} {preview.unit} × {preview.reps || "—"} · {preview.performed_on || "дата не вказана"}</p><p>{preview.category === "verified_competition" ? "Verified-змагання" : "Особистий результат"}{preview.challenge_id ? " · verified-only батл" : ""}</p><p>Файл: {evidenceName || "не обрано"} · видимість: лише ви та уповноважені модератори</p></div>
      <label className="verification-consent"><input type="checkbox" name="evidence_consent" required={Boolean(evidenceName) || preview.category === "verified_competition"} /><span>Якщо додаю файл, погоджуюся на його приватне зберігання та перегляд уповноваженими модераторами лише для перевірки. Публічне відображення не надається.</span></label>
      <div className="verification-preview"><Upload size={16} /><span>Перед надсиланням перевір назву файлу та переконайся, що фото не містить небажаних даних. Рішення ухвалює людина, автоматичні перевірки лише перевіряють тип/розмір файлу та дублікати.</span></div>
      <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Надсилаємо..." : "Зберегти / надіслати на перевірку"}</button>
    </form>
    <section className="verification-history"><div className="section-heading"><div><p className="eyebrow">ІСТОРІЯ РІШЕНЬ</p><h2>Мої подання</h2></div></div>
      {loading ? <p className="quiet-empty">Завантаження…</p> : submissions.length === 0 ? <p className="quiet-empty">Подань ще немає. Звичайний журнал тренувань працює окремо.</p> : submissions.map((submission) => <article className="panel verification-submission" key={submission.id}>
        <div className="verification-submission-heading">        <strong>{exerciseOptions.find((exercise) => exercise.id === submission.exercise_id)?.name_uk ?? submission.exercise_id}</strong><span className={`verification-status verification-${submission.status}`}>{STATUS_LABELS[submission.status] ?? submission.status}</span></div>
        <p>{submission.result} {submission.unit} × {submission.reps} · {submission.performed_on}</p>
        {submission.context && <p className="form-note">{submission.context}</p>}
        {submission.decision_reason && <p className="verification-decision">Рішення модератора: {submission.decision_reason}</p>}
        {submission.verification_method && <p className="form-note">Метод: ручна перевірка модератором · {submission.verified_at ? new Date(submission.verified_at).toLocaleString("uk-UA") : ""}</p>}
        <small>{submission.verification_evidence.length ? `Доказів: ${submission.verification_evidence.length} · доступно лише вам і модераторам` : "Без доказу · лише особистий самостійно заявлений запис"}</small>
        {submission.status === "needs_more_evidence" && <form className="verification-followup" onSubmit={(event) => void addEvidence(event, submission.id)}><label className="form-field"><span>Додати доказ</span><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf" onChange={(event) => setExtraEvidence((current) => ({ ...current, [submission.id]: event.target.files?.[0] }))} required /></label><button className="button button-secondary button-small" disabled={busy || !extraEvidence[submission.id]}>Надіслати додатковий доказ</button></form>}
        {submission.status === "rejected" && <div className="verification-followup"><label className="form-field"><span>Причина апеляції</span><textarea value={appealReasons[submission.id] ?? ""} onChange={(event) => setAppealReasons((current) => ({ ...current, [submission.id]: event.target.value }))} minLength={10} maxLength={2000} rows={2} placeholder="Поясни, чому просиш переглянути рішення" /></label><button className="button button-secondary button-small" onClick={() => void appeal(submission.id)}>Подати апеляцію</button></div>}
      </article>)}
    </section>
  </div>;
}
