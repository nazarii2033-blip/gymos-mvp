"use client";

import { useEffect } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return <main className="not-found-shell"><span className="brand-symbol">G</span><p className="eyebrow">ЩОСЬ ПІШЛО НЕ ТАК</p><h1>Спробуй ще раз.</h1><p>Тренувальні дані залишилися недоторканими. Онови сторінку або повернись до огляду.</p><div><button className="button button-primary" onClick={reset}><RefreshCw size={16} /> Повторити</button><Link className="button button-secondary" href="/app">До огляду</Link></div></main>;
}
