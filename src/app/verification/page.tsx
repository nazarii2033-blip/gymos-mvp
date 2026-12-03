import Link from "next/link";
import VerificationWorkspace from "./workspace";

export default function VerificationPage() {
  return <main className="verification-page">
    <header className="verification-header"><Link className="brand-lockup" href="/app"><span className="brand-symbol">G</span><span className="brand-word">GYMOS</span><span className="brand-period">.</span></Link><Link className="text-button" href="/app">← До залу</Link></header>
    <VerificationWorkspace />
  </main>;
}
