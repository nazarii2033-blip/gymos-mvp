"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, LockKeyhole, ShieldCheck } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

function authErrorMessage(message: string) {
  const normalized = message.toLowerCase();
  if (normalized.includes("invalid login credentials")) return "Електронна пошта або пароль неправильні.";
  if (normalized.includes("user already registered")) return "Ця електронна пошта вже зареєстрована. Увійди в акаунт.";
  if (normalized.includes("email not confirmed")) return "Підтвердь електронну пошту за посиланням у листі.";
  if (normalized.includes("password")) return "Пароль має містити щонайменше 8 символів.";
  if (normalized.includes("username")) return "Це ім'я користувача вже зайняте.";
  return "Не вдалося виконати запит. Перевір дані та спробуй ще раз.";
}

export default function AuthPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const available = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

  useEffect(() => {
    const client = createSupabaseBrowserClient();
    if (!client) return;
    void client.auth.getUser().then(({ data }) => {
      if (data.user) router.replace("/app");
    });
  }, [router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (!available) {
      setIsError(true);
      setMessage("Живий вхід недоступний: додай URL та anon key Supabase у .env.local. Демо працює без акаунта.");
      return;
    }
    setBusy(true);
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setBusy(false);
      return;
    }
    const result = mode === "signin"
      ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
      : await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              display_name: displayName.trim(),
              username: username.trim().toLowerCase(),
            },
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
    setBusy(false);
    if (result.error) {
      setIsError(true);
      setMessage(authErrorMessage(result.error.message));
      return;
    }
    setIsError(false);
    if (mode === "signup" && !result.data.session) {
      setMessage("Акаунт створено. Перевір пошту та підтвердь адресу, щоб увійти.");
      return;
    }
    router.push("/app");
    router.refresh();
  }

  return <main className="auth-shell">
    <section className="auth-art"><Link href="/" className="brand-lockup"><span className="brand-symbol">G</span><span className="brand-word">GYMOS</span><span className="brand-period">.</span></Link><div className="auth-art-copy"><p className="eyebrow">СИЛА ЛЮБИТЬ ФАКТИ</p><h1>Train hard.<br /><span>Prove it.</span></h1><p>Твій журнал. Твої рекорди. Друзі, які допомагають не збавляти темп.</p></div><span className="auth-art-footer">Дані тренувань — самостійно внесені записи.</span></section>
    <section className="auth-panel"><div className="auth-form-wrap"><Link href="/" className="auth-back"><ArrowLeft size={15} /> На головну</Link><p className="eyebrow">{mode === "signin" ? "ЗНОВУ В РОБОТІ" : "ТВІЙ НОВИЙ СТАРТ"}</p><h2>{mode === "signin" ? "Увійти в GYMOS" : "Створити акаунт"}</h2><p>{mode === "signin" ? "Продовжуй там, де зупинився." : "Заповни профіль і починай фіксувати прогрес."}</p>
      <form className="auth-form" onSubmit={submit}>
        {mode === "signup" && <><label className="form-field"><span>Відображуване ім&apos;я</span><input autoComplete="name" required minLength={2} maxLength={60} value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Олексій" /></label><label className="form-field"><span>Унікальний username</span><input autoComplete="username" required pattern="[A-Za-z0-9._]{3,30}" minLength={3} maxLength={30} value={username} onChange={(event) => setUsername(event.target.value.toLowerCase())} placeholder="oleksiy.strength" /></label></>}
        <label className="form-field"><span>Електронна пошта</span><input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" /></label>
        <label className="form-field"><span>Пароль</span><input type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} required minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Щонайменше 8 символів" /></label>
        {message && <p className={isError ? "auth-error" : "auth-success"} role={isError ? "alert" : "status"}>{message}</p>}
        <button className="button button-primary" disabled={busy || !available} type="submit">{busy ? "Зачекай..." : mode === "signin" ? "Увійти" : "Зареєструватися"}<ArrowLeft className="arrow-rtl" size={16} /></button>
      </form>
      <p className="auth-switch">{mode === "signin" ? "Ще без акаунта?" : "Вже зареєстрований?"}<button onClick={() => { setMode((current) => current === "signin" ? "signup" : "signin"); setMessage(""); }}>{mode === "signin" ? "Створити профіль" : "Увійти"}</button></p>
      <div className="auth-warning"><LockKeyhole size={15} /><span>{available ? "Паролі обробляє Supabase Auth. Під час реєстрації може знадобитися підтвердження електронної пошти." : "Для живого входу потрібен Supabase. Без ключів можна відкрити демо без реєстрації."}</span></div>
      <Link className="button button-secondary auth-demo" href="/app?demo=1"><ShieldCheck size={15} /> Перейти до демо без акаунта</Link>
    </div></section>
  </main>;
}
