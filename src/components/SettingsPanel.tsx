'use client';

import { Brain, Check, ChevronDown, ExternalLink, Eye, EyeOff, Info, KeyRound, Monitor, Moon, Palette, ShieldCheck, Sparkles, Sun, Trash2, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import pkg from '../../package.json';
import { clearUserKey, getUserKey, maskKey, setUserKey } from '@/lib/groqKey';
import { useMemory } from './memory';
import { useTheme, type ThemeChoice } from './theme';

type Tab = 'appearance' | 'ai' | 'data' | 'privacy' | 'about';
const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: 'appearance', label: 'Appearance', icon: <Palette size={16} /> },
  { id: 'ai', label: 'AI', icon: <Sparkles size={16} /> },
  { id: 'data', label: 'Learning data', icon: <Brain size={16} /> },
  { id: 'privacy', label: 'Privacy', icon: <ShieldCheck size={16} /> },
  { id: 'about', label: 'About', icon: <Info size={16} /> },
];

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="fade-in space-y-5">
      <div>
        <h3 className="text-xl font-semibold">{title}</h3>
        {hint && <p className="mt-1 text-sm text-text2">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-4 border-t border-line py-3 text-sm first:border-t-0"><span className="text-text2">{label}</span><span className="text-right">{children}</span></div>
);

function Appearance() {
  const { choice, set } = useTheme();
  const opts: { id: ThemeChoice; label: string; icon: ReactNode; bg: string; fg: string; line: string }[] = [
    { id: 'light', label: 'Light', icon: <Sun size={15} />, bg: '#fbf9f1', fg: '#1b1c17', line: '#d5d4cb' },
    { id: 'dark', label: 'Dark', icon: <Moon size={15} />, bg: '#13140f', fg: '#e4e3da', line: '#32352f' },
    { id: 'system', label: 'System', icon: <Monitor size={15} />, bg: 'linear-gradient(105deg,#fbf9f1 50%,#13140f 50%)', fg: '#8cd3ca', line: '#6f7977' },
  ];
  return (
    <Section title="Appearance" hint="Changes apply immediately.">
      <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Theme">
        {opts.map((o) => {
          const on = choice === o.id;
          return (
            <button key={o.id} role="radio" aria-checked={on} onClick={() => set(o.id)}
              className={`rounded-xl border p-2 text-left text-sm transition-colors ${on ? 'border-accent bg-accent-soft' : 'border-line hover:border-text2'}`}>
              <div className="mb-2 h-16 rounded-lg border p-2" style={{ background: o.bg, borderColor: o.line }} aria-hidden>
                <div className="mb-1.5 h-1.5 w-8 rounded-full" style={{ background: o.fg, opacity: 0.8 }} />
                <div className="h-1.5 w-12 rounded-full" style={{ background: o.fg, opacity: 0.35 }} />
              </div>
              <div className="flex items-center gap-1.5 px-1 pb-0.5">{o.icon}<span className="font-medium">{o.label}</span>{on && <Check size={14} className="ml-auto text-accent" />}</div>
            </button>
          );
        })}
      </div>
    </Section>
  );
}

function AiAccess() {
  const [saved, setSaved] = useState<string | null>(() => getUserKey());
  const [pick, setPick] = useState<'shared' | 'personal'>(() => (getUserKey() ? 'personal' : 'shared'));
  const [replacing, setReplacing] = useState(false);
  const [draft, setDraft] = useState('');
  const [show, setShow] = useState(false);
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const connect = async () => {
    const k = draft.trim();
    setChecking(true); setMsg(null);
    try {
      const r = await fetch('/api/groq-key', { method: 'POST', headers: { 'x-groq-key': k } });
      const j = (await r.json()) as { ok: boolean; message?: string };
      if (j.ok) { setUserKey(k); setSaved(k); setDraft(''); setShow(false); setReplacing(false); setMsg({ ok: true, text: 'Key works. New messages now use your key.' }); }
      else setMsg({ ok: false, text: j.message ?? 'Key not accepted.' });
    } catch { setMsg({ ok: false, text: 'Could not check the key. Try again.' }); }
    setChecking(false);
  };
  const disconnect = () => { clearUserKey(); setSaved(null); setReplacing(false); setPick('shared'); setMsg({ ok: true, text: 'Key removed. The shared AI is used again.' }); };
  const choose = (m: 'shared' | 'personal') => { if (m === 'shared' && saved) disconnect(); else { setPick(m); setMsg(null); } };

  const options = [
    { id: 'shared' as const, title: 'Shared free AI', desc: 'No setup. Has a small daily limit shared by all learners.' },
    { id: 'personal' as const, title: 'Personal Groq API key', desc: 'Your own free Groq key and quota. Kept in this tab only.' },
  ];
  const inputShown = pick === 'personal' && (!saved || replacing);

  return (
    <Section title="AI configuration" hint={saved ? 'Active: your personal Groq key.' : 'Active: shared free AI.'}>
      <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="AI access mode">
        {options.map((o) => {
          const on = pick === o.id;
          return (
            <button key={o.id} role="radio" aria-checked={on} onClick={() => choose(o.id)}
              className={`rounded-xl border p-3.5 text-left transition-colors ${on ? 'border-accent bg-accent-soft' : 'border-line hover:border-text2'}`}>
              <span className="flex items-center gap-2 text-sm font-medium">
                <span className={`flex h-4 w-4 items-center justify-center rounded-full border ${on ? 'border-accent' : 'border-line'}`}>{on && <span className="h-2 w-2 rounded-full bg-accent" />}</span>
                {o.title}
              </span>
              <span className="mt-1 block pl-6 text-xs leading-5 text-text2">{o.desc}</span>
            </button>
          );
        })}
      </div>

      {pick === 'shared' && !saved && (
        <p className="text-sm text-text2">When the shared limit is reached, the companion says so and you can keep practising verified questions without AI. Groq does not report usage to this app, so no usage figures are shown.</p>
      )}

      {pick === 'personal' && saved && (
        <div className="space-y-3">
          <Row label="Status"><span className="inline-flex items-center gap-1.5 font-medium text-good"><span className="h-2 w-2 rounded-full bg-good" />Connected</span></Row>
          <Row label="Key"><code className="font-mono text-xs">{maskKey(saved)}</code></Row>
          <div className="flex gap-2">
            <button className="btn" onClick={() => { setReplacing((r) => !r); setMsg(null); }}><KeyRound size={14} />Replace</button>
            <button className="btn" onClick={disconnect}>Disconnect</button>
          </div>
        </div>
      )}

      {inputShown && (
        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="groq-key">Groq API key</label>
          <div className="flex gap-2">
            <div className="flex min-w-0 flex-1 items-center rounded-lg border border-line bg-surface focus-within:border-accent">
              <input id="groq-key" className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm outline-none" type={show ? 'text' : 'password'} autoComplete="off" spellCheck={false}
                placeholder="gsk_…" aria-label="Your Groq API key" value={draft} onChange={(e) => setDraft(e.target.value)} />
              <button className="px-2.5 text-text2 hover:text-text" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide key' : 'Show key'} type="button">{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
            </div>
            <button className="btn btn-primary" onClick={connect} disabled={checking || draft.trim().length < 10}>{checking ? 'Checking…' : 'Validate & Connect'}</button>
          </div>
          <a className="inline-flex items-center gap-1 text-xs text-text2 hover:text-accent" href="https://console.groq.com/keys" target="_blank" rel="noreferrer">Get a free key at console.groq.com/keys <ExternalLink size={11} /></a>
        </div>
      )}
      {msg && <p className={`text-sm ${msg.ok ? 'text-good' : 'text-bad'}`} role="status">{msg.text}</p>}
    </Section>
  );
}

function LearningData() {
  const memory = useMemory();
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
  const wipe = async () => {
    setState('working');
    try { await memory.deleteAll(); setState('done'); setConfirming(false); } catch { setState('error'); }
  };
  return (
    <Section title="Learning data & memory" hint="Your attempts and session summaries are saved so the companion can pick up where you left off.">
      <div>
        <Row label="Session"><span className="inline-flex items-center gap-1.5 font-medium"><span className={`h-2 w-2 rounded-full ${memory.available ? 'bg-good' : 'bg-text2'}`} />{memory.available ? 'Anonymous session active' : 'Cloud history not connected'}</span></Row>
        {memory.available && <Row label="Questions tried / solved">{memory.seen.size} / {memory.solved.size}</Row>}
      </div>
      <p className="text-sm text-text2">History belongs to an anonymous account tied to this browser. There is no sign-in, so a different browser or device starts fresh, and clearing site data loses access to it.</p>
      {memory.available && (
        !confirming ? (
          <button className="btn" onClick={() => { setConfirming(true); setState('idle'); }}><Trash2 size={15} />Delete my learning history</button>
        ) : (
          <div className="rounded-xl border border-bad/40 bg-bad-soft/50 p-4 text-sm">
            <p className="mb-3">This permanently deletes your attempts, sessions, interviews, saved questions and profile notes.</p>
            <div className="flex gap-2">
              <button className="btn" onClick={wipe} disabled={state === 'working'}>{state === 'working' ? 'Deleting…' : 'Yes, delete everything'}</button>
              <button className="btn btn-ghost" onClick={() => setConfirming(false)}>Cancel</button>
            </div>
          </div>
        )
      )}
      {state === 'done' && <p className="text-sm text-good" role="status">Deleted.</p>}
      {state === 'error' && <p className="text-sm text-bad" role="alert">Could not delete. Try again.</p>}
    </Section>
  );
}

function Privacy() {
  const items = [
    { t: 'AI data sharing', s: 'Messages and queries go to Groq.', d: 'Your messages, SQL queries and a short summary of your learning history are sent to Groq, an external AI provider, to generate replies.' },
    { t: 'Local SQL execution', s: 'Queries run in your browser.', d: 'SQL runs only in your browser, in a local SQLite engine. Query execution and checking never leave your device.' },
    { t: 'Cloud storage', s: 'History lives in Convex, anonymously.', d: 'Learning history is stored in Convex under an anonymous account tied to this browser. Clearing site data loses access to it. You can delete it from Learning data.' },
    { t: 'Credentials', s: 'Your key stays in this tab.', d: 'A personal Groq key is kept in this tab’s session storage only and discarded when you close it. It is sent with your requests, used once to call Groq, and never stored or logged on our servers.' },
    { t: 'Voice and tracking', s: 'No analytics, ads or trackers.', d: 'Voice input, if you use it, is handled by your browser’s speech service, which may be online.' },
  ];
  return (
    <Section title="Privacy & security">
      <div className="divide-y divide-line border-y border-line">
        {items.map((i) => (
          <details key={i.t} className="group py-3 text-sm">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
              <span><span className="font-medium">{i.t}</span><span className="block text-text2">{i.s}</span></span>
              <ChevronDown size={16} className="shrink-0 text-text2 transition-transform group-open:rotate-180" />
            </summary>
            <p className="mt-2 leading-6 text-text2">{i.d}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}

function About() {
  const dep = (n: string) => String((pkg.dependencies as Record<string, string>)[n] ?? '').replace(/^[\^~]/, '');
  return (
    <Section title="About">
      <div>
        <Row label="Application">SQLMentor</Row>
        <Row label="Version">{pkg.version}</Row>
        <Row label="Framework">Next.js {dep('next')} · React {dep('react')}</Row>
        <Row label="SQL engine">SQLite (WebAssembly), in-browser</Row>
        <Row label="AI">Vercel AI SDK · Groq</Row>
        <Row label="Memory">Convex (anonymous auth)</Row>
      </div>
    </Section>
  );
}

export default function SettingsPanel({ onClose, initialTab = 'appearance' }: { onClose: () => void; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-0 sm:p-6" role="dialog" aria-modal="true" aria-label="Settings" onClick={onClose}>
      <div className="fade-in flex h-dvh w-full max-w-3xl flex-col overflow-hidden bg-bg shadow-2xl sm:h-[min(620px,90dvh)] sm:rounded-2xl sm:border sm:border-line" onClick={(e) => e.stopPropagation()}>
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-5">
          <h2 className="text-lg font-semibold">Settings</h2>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close settings"><X size={17} /></button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-panel p-2 sm:w-52 sm:flex-col sm:border-b-0 sm:border-r sm:p-3" role="tablist" aria-label="Settings sections">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${tab === t.id ? 'bg-accent-soft font-medium text-accent' : 'text-text2 hover:bg-muted hover:text-text'}`}>
                {t.icon}{t.label}
              </button>
            ))}
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-8" role="tabpanel">
            {tab === 'appearance' && <Appearance />}
            {tab === 'ai' && <AiAccess />}
            {tab === 'data' && <LearningData />}
            {tab === 'privacy' && <Privacy />}
            {tab === 'about' && <About />}
          </div>
        </div>
      </div>
    </div>
  );
}
