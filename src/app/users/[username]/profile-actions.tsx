"use client";

import { useState } from "react";
import { ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";

export function ProfileActions({ username }: { username: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function block() {
    if (!window.confirm(`Заблокувати @${username}? Дружбу та запити буде припинено.`)) return;
    setBusy(true);
    const response = await fetch(`/api/profiles/${encodeURIComponent(username)}`, { method: "POST" });
    setBusy(false);
    if (!response.ok) {
      setMessage("Не вдалося заблокувати профіль.");
      return;
    }
    router.replace("/app");
    router.refresh();
  }

  return <div className="public-profile-actions"><button className="button button-quiet" disabled={busy} onClick={block}><ShieldAlert size={15} /> {busy ? "Зачекай..." : "Заблокувати профіль"}</button>{message && <span role="alert">{message}</span>}</div>;
}
