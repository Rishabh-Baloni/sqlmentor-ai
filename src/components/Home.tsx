'use client';

import { ArrowUp, BookOpen, ChevronDown, Moon, Settings, Sun, Swords, Target, Timer } from 'lucide-react';
import { useEffect, useState } from 'react';
import Mark from './Mark';
import { useMemory } from './memory';
import { useTheme } from './theme';
import SettingsPanel from './SettingsPanel';

const NOTICE_KEY = 'sqlmentor-ai-notice';
const when = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export default function Home({ onStart }: { onStart: (prompt: string) => void }) {
  const memory = useMemory();
  const theme = useTheme();
  const [text, setText] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [showSettings, setShowSettings] = useState<false | 'appearance' | 'privacy'>(false);
  // First-use AI disclosure: shown until the learner has started once, then only the quiet Privacy link remains.
  const [firstUse, setFirstUse] = useState(false);
  useEffect(() => { try { setFirstUse(!localStorage.getItem(NOTICE_KEY)); } catch { /* ignore */ } }, []);
  const last = memory.sessions[0];

  const go = (t: string) => { const v = t.trim(); if (!v) return; try { localStorage.setItem(NOTICE_KEY, '1'); } catch { /* ignore */ } onStart(v); };

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between px-5">
        <span />
        <span className="flex items-center gap-1">
        <button className="btn btn-ghost" onClick={() => theme.set(theme.dark ? 'light' : 'dark')} aria-label="Toggle color theme">{theme.dark ? <Sun size={17} /> : <Moon size={17} />}</button>
        <button className="btn btn-ghost" onClick={() => setShowSettings('appearance')} aria-label="Settings"><Settings size={17} /></button>
        </span>
      </header>
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-5 pb-24">
        <div className="mb-8 flex flex-col items-center gap-4 text-center">
          <Mark />
          <h1 className="text-[28px] font-semibold leading-9 sm:text-4xl sm:leading-[44px]">SQLMentor</h1>
          <p className="text-base text-text2">Learn SQL by doing it, with a tutor that adapts.</p>
        </div>

        <form className="card flex items-end gap-2 p-3" onSubmit={(e) => { e.preventDefault(); go(text); }}>
          <textarea className="max-h-40 min-h-[2.75rem] flex-1 resize-none bg-transparent px-3 py-2 text-base outline-none placeholder:text-text2/70" rows={2} value={text} aria-label="What do you want to work on?"
            placeholder="What do you want to work on? e.g. Teach me LEFT JOIN"
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(text); } }} />
          <button className="btn btn-primary !rounded-full !p-2.5" type="submit" disabled={!text.trim()} aria-label="Start"><ArrowUp size={18} /></button>
        </form>

        <div className="mt-5 flex flex-wrap justify-center gap-2.5">
          <button className="chip" onClick={() => go(text.trim() ? `Teach me ${text.trim()}` : 'Teach me something useful for SQL interviews. Ask me one quick question about my experience first.')}><BookOpen className="mr-1.5 inline" size={14} />Teach me</button>
          <button className="chip" onClick={() => go('Challenge me with a SQL problem that fits my level.')}><Target className="mr-1.5 inline" size={14} />Challenge me</button>
          <button className="chip" onClick={() => go('I want a mock SQL interview.')}><Timer className="mr-1.5 inline" size={14} />Interview me</button>
          <button className="chip" onClick={() => go(last ? 'Continue where I left off.' : 'I am new here. Help me get started.')}><Swords className="mr-1.5 inline" size={14} />Continue learning</button>
        </div>

        {memory.sessions.length > 0 && (
          <div className="mt-10 text-sm">
            <button className="mx-auto flex items-center gap-1 text-text2 hover:text-text" onClick={() => setShowHistory((s) => !s)} aria-expanded={showHistory}>
              Previous sessions <ChevronDown size={14} className={showHistory ? 'rotate-180' : ''} />
            </button>
            {showHistory && (
              <ul className="fade-in mt-3 flex flex-col gap-2">
                {memory.sessions.map((s, i) => (
                  <li key={i} className="card p-3">
                    <div className="flex items-baseline justify-between gap-2"><span className="font-medium">{s.title}</span><span className="text-xs text-text2">{when(s.endedAt)}</span></div>
                    <p className="mt-0.5 text-text2">{s.summary}</p>
                  </li>
                ))}
                {memory.canLoadMore && <button className="btn mx-auto" onClick={memory.loadMore}>Show more</button>}
              </ul>
            )}
          </div>
        )}
        <p className="mt-10 text-center text-xs text-text2">{firstUse && <>Replies are written by an AI provider, so your messages are shared with it. </>}<button className="underline underline-offset-2 hover:text-text" onClick={() => setShowSettings('privacy')}>Privacy</button></p>
      </main>
      {showSettings && <SettingsPanel initialTab={showSettings} onClose={() => setShowSettings(false)} />}
    </div>
  );
}
