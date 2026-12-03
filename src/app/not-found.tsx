import Link from "next/link";

export default function NotFound() {
  return <main className="not-found-shell"><span className="brand-symbol">G</span><p className="eyebrow">404 · НЕ ЗНАЙШЛИ ЦЮ СТОРІНКУ</p><h1>Тут порожньо.</h1><p>Можливо, посилання застаріло або профіль приватний.</p><div><Link className="button button-primary" href="/">На головну</Link><Link className="button button-secondary" href="/app?demo=1">Відкрити демо</Link></div></main>;
}
