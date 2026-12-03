import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { Activity, ArrowLeft, LockKeyhole, Medal } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ProfileActions } from "./profile-actions";

type ProfileSummary = {
  profile: { username: string; displayName: string; bio: string; avatarUrl: string | null };
  stats: { workouts: number; thisWeek: number };
  records: Array<{ exerciseId: string; exerciseName: string; weight: number; reps: number; date: string }>;
};

export default function PublicProfilePage({ params }: { params: Promise<{ username: string }> }) {
  return <Suspense fallback={<main className="app-loading"><span className="loading-mark">G</span><span>Завантажуємо профіль...</span></main>}><ProfileContent params={params} /></Suspense>;
}

async function ProfileContent({ params }: { params: Promise<{ username: string }> }) {
  await connection();
  const { username } = await params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/auth");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth");
  const { data, error } = await supabase.rpc("public_profile_summary", { profile_username: username.toLowerCase() });
  if (error || !data) notFound();
  const summary = data as ProfileSummary;
  const date = (value: string) => new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric" }).format(new Date(value));

  return <main className="public-profile-shell">
    <header className="public-profile-top"><Link className="brand-lockup" href="/app"><span className="brand-symbol">G</span><span className="brand-word">GYMOS</span><span className="brand-period">.</span></Link><Link className="auth-back" href="/app"><ArrowLeft size={15} /> До тренувального простору</Link></header>
    <section className="public-profile-content"><div className="public-profile-head"><div className="profile-avatar-large">{summary.profile.displayName.slice(0, 1).toUpperCase()}</div><p className="eyebrow">ПРОФІЛЬ АТЛЕТА</p><h1>{summary.profile.displayName}</h1><span className="public-username">@{summary.profile.username}</span><p className="public-bio">{summary.profile.bio || ""}</p></div>
      <div className="public-stats"><div><Activity size={17} /><span>Завершених тренувань</span><strong>{summary.stats.workouts}</strong></div><div><Activity size={17} /><span>Цього тижня</span><strong>{summary.stats.thisWeek}</strong></div><div><LockKeyhole size={17} /><span>Доступ</span><strong>Статистика</strong></div></div>
      <section className="section-block public-records"><div className="section-heading"><div><p className="eyebrow">ЗАПИСАНІ РЕЗУЛЬТАТИ</p><h2>Особисті рекорди</h2></div><Medal size={18} /></div>{summary.records.length === 0 ? <p className="quiet-empty">Публічних рекордів поки немає.</p> : <div className="record-grid">{summary.records.map((record) => <article className="record-card" key={record.exerciseId}><div className="record-mark"><Medal size={17} /></div><div><span>{record.exerciseName}</span><strong>{record.weight}<small> кг × {record.reps}</small></strong><small className="record-date">{date(record.date)}</small></div></article>)}</div>}<div className="info-strip"><LockKeyhole size={16} /><p>Відображаються лише агреговані показники та найважчі завершені підходи. Повний журнал тренувань приватний. Усі записи внесені користувачем і не проходять незалежну перевірку.</p></div></section>
      <ProfileActions username={summary.profile.username} />
    </section>
  </main>;
}
