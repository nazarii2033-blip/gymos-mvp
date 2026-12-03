import Link from "next/link";
import { ArrowDownRight, ArrowRight, Award, BarChart3, Dumbbell, Trophy } from "lucide-react";

export default function Home() {
  return (
    <main className="landing-shell">
      <header className="landing-header">
        <Link href="/" className="brand-lockup"><span className="brand-symbol">G</span><span className="brand-word">GYMOS</span><span className="brand-period">.</span></Link>
        <nav className="landing-links" aria-label="Навігація"><a href="#how">Як це працює</a><a href="#features">Можливості</a></nav>
        <div className="landing-auth"><Link href="/auth">Увійти</Link><Link href="/app?demo=1" className="button button-small button-primary">Відкрити демо <ArrowRight size={15} /></Link></div>
      </header>
      <section className="landing-hero">
        <div className="hero-copy">
          <p className="hero-eyebrow"><span /> СОЦІАЛЬНИЙ ФІТНЕС, ЯКИЙ РАХУЄ</p>
          <h1>Train hard.<br /><span>Prove it.</span></h1>
          <p className="hero-description">Тренуйся з планом. Фіксуй кожен підхід. Ділись прогресом із тими, хто теж не пропускає день ніг.</p>
          <div className="hero-actions"><Link href="/app?demo=1" className="button button-primary hero-cta">Спробувати демо <ArrowRight size={17} /></Link><Link href="/auth" className="hero-login">Створити акаунт <ArrowDownRight size={16} /></Link></div>
          <div className="hero-trust"><span><ShieldMark /> Твої дані під твоїм контролем</span><span>Демо працює без реєстрації</span></div>
        </div>
        <div className="hero-visual" aria-label="Попередній перегляд демонстраційної панелі GYMOS">
          <div className="preview-orbit orbit-one" /><div className="preview-orbit orbit-two" />
          <div className="preview-shell">
            <div className="preview-header"><span className="preview-brand"><span className="brand-symbol">G</span> GYMOS</span><span className="preview-demo-tag">ЗРАЗКОВІ ДАНІ</span></div>
            <div className="preview-greeting"><span>ПОНЕДІЛОК, 19 ЖОВТНЯ</span><strong>Твоя робота<span>.</span></strong></div>
            <div className="preview-stats"><div><small>ЦЬОГО ТИЖНЯ</small><strong>3<em> / 4</em></strong><span className="preview-meter"><i /></span></div><div><small>ОСОБИСТІ РЕКОРДИ</small><strong>6<em> PR</em></strong><span>найважчий підхід</span></div></div>
            <div className="preview-session"><div className="preview-section-title"><span>ОСТАННЄ ТРЕНУВАННЯ</span><span>19.10</span></div><div className="preview-exercise"><span className="preview-exercise-mark"><Dumbbell size={15} /></span><span><strong>Жим штанги лежачи</strong><small>4 підходи · 82,5 кг × 6</small></span><Award size={17} /></div><div className="preview-exercise"><span className="preview-exercise-mark muted-mark"><BarChart3 size={15} /></span><span><strong>Тяга штанги</strong><small>3 підходи · 65 кг × 8</small></span><span className="preview-pr">PR</span></div></div>
            <div className="preview-battle"><div className="battle-icon"><Trophy size={16} /></div><div><strong>Тиждень без пропусків</strong><small>Ти <b>75%</b><span> · </span>@marta.lifts 50%</small></div><span className="battle-arrow">↗</span></div>
          </div>
          <div className="visual-caption"><span className="caption-line" /> ІНТЕРФЕЙС ДЕМО-РЕЖИМУ</div>
        </div>
        <div className="hero-index">01 <span /> 04</div>
      </section>
      <section className="landing-marquee" aria-label="Слоган"><span>ФІКСУЙ</span><i>·</i><span>РОЗВИВАЙСЯ</span><i>·</i><span>ПОКАЗУЙ</span><i>·</i><strong>TRAIN HARD. PROVE IT.</strong></section>
      <section className="landing-features" id="features"><div className="features-intro"><p className="eyebrow">МЕНШЕ ШУМУ. БІЛЬШЕ ПРОГРЕСУ.</p><h2>Твоя сила —<br />у фактах.</h2><p>GYMOS перетворює кожен підхід на зрозумілу історію прогресу. Без магії. Лише твоя робота.</p></div><div className="feature-list"><article><span className="feature-number">01</span><div><h3>Тренування без здогадок</h3><p>Вага, повторення, RPE та історія попереднього результату — все під рукою.</p></div><Dumbbell size={21} /></article><article><span className="feature-number">02</span><div><h3>Рекорди, які можна показати</h3><p>Знай найкращий записаний підхід і створи вертикальну PNG-картку.</p></div><Award size={21} /></article><article><span className="feature-number">03</span><div><h3>Дружнє змагання</h3><p>Батли на регулярність або власний прогрес. Посильні цілі, чесний рахунок.</p></div><Trophy size={21} /></article></div></section>
      <section className="landing-how" id="how"><div><p className="eyebrow">СТАРТ ЗА ХВИЛИНУ</p><h2>Один підхід за раз.</h2></div><div className="how-steps"><div><span>01</span><strong>Запиши</strong><p>Додай вправу та зафіксуй підходи.</p></div><div><span>02</span><strong>Порівняй</strong><p>Побач прогрес без приблизних обіцянок.</p></div><div><span>03</span><strong>Поділись</strong><p>Збережи картку або кинь виклик другу.</p></div></div></section>
      <footer className="landing-footer"><Link href="/" className="brand-lockup"><span className="brand-symbol">G</span><span className="brand-word">GYMOS</span><span className="brand-period">.</span></Link><span>Train hard. Prove it.</span><div><Link href="/auth">Увійти</Link><Link href="/app?demo=1">Демо</Link></div></footer>
    </main>
  );
}

function ShieldMark() {
  return <span className="shield-mark">✓</span>;
}
