'use client';

import type { UIMessage } from 'ai';
import { Mic, Send, Square, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import Markdown from './Markdown';
import Mark from './Mark';
import { plainText, stripToolLeaks } from '@/lib/markdown';
import { eventLabel, isEvent } from '@/lib/events';
import type { Suggestion } from '@/lib/workspace';
import { canListen, canSpeak, listenOnce, speak, stopSpeaking } from '@/lib/voice';

export interface Notice { id: number; text: string }

const TOOL_LABEL: Record<string, string> = {
  open_demo: 'Opened an interactive demo', select_exercise: 'Picked a challenge', generate_exercise: 'Wrote a new practice question',
  ask_question: 'Asked a quick question', show_steps: 'Showed step-by-step', propose_interview: 'Proposed a mock interview',
  recommend_next: 'Suggested next steps', remember_profile: 'Noted something about you',
};

function assistantText(m: UIMessage) {
  return m.parts.filter((p) => p.type === 'text').map((p) => (p as { text: string }).text).join('\n');
}

export default function Companion({
  messages, busy, locked, aiNote, notices, suggestions, localActions, onSend, onStop, onSuggest, voiceOn = true,
}: {
  messages: UIMessage[]; busy: boolean; locked: boolean; aiNote: string | null;
  notices: Notice[]; suggestions: Suggestion[]; localActions: Suggestion[];
  onSend: (text: string) => void; onStop: () => void; onSuggest: (s: Suggestion) => void; voiceOn?: boolean;
}) {
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceMsg, setVoiceMsg] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const stopListen = useRef<(() => void) | null>(null);
  // Hydration-safe feature detection.
  const [features, setFeatures] = useState({ listen: false, speak: false });
  useEffect(() => setFeatures({ listen: canListen(), speak: canSpeak() }), []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [messages, notices, busy, aiNote]);
  useEffect(() => () => stopSpeaking(), []);

  const submit = () => { const t = text.trim(); if (!t || busy || locked) return; setText(''); onSend(t); };

  const mic = async () => {
    if (listening) { stopListen.current?.(); return; }
    setVoiceMsg('Listening… your browser may send audio to its own speech service.');
    setListening(true);
    const l = listenOnce(); stopListen.current = l.stop;
    try { const t = await l.result; if (t) setText((x) => (x ? x + ' ' : '') + t); setVoiceMsg(null); }
    catch (e) { setVoiceMsg((e as Error).message === 'not-allowed' ? 'Microphone permission was denied.' : 'Voice input did not work. You can keep typing.'); }
    finally { setListening(false); stopListen.current = null; }
  };

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label="Companion">
      <div className="flex-1 space-y-5 overflow-y-auto px-1 py-2" aria-live="polite">
        {messages.map((m, mi) => {
          if (m.role === 'user') {
            const t = assistantText(m);
            return isEvent(t)
              ? /^Submitted an answer/.test(eventLabel(t)) ? null : <div key={m.id} className="fade-in flex items-center gap-2 rounded-md border border-line bg-accent-soft/70 px-3 py-1 text-xs text-text2"><span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />{eventLabel(t)}</div>
              : <div key={m.id} className="fade-in ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-xl rounded-tr-sm bg-bubble px-4 py-2.5 text-sm leading-[22px] text-bubble-fg">{t}</div>;
          }
          const body = stripToolLeaks(assistantText(m));
          // Replies to a wrong submission or a help request must not contain a full solution block.
          const prev = mi > 0 && messages[mi - 1].role === 'user' ? assistantText(messages[mi - 1]) : '';
          const guarded = isEvent(prev) && /^Submitted an answer: (?!correct)|^Asked for|^Asked to be walked/.test(eventLabel(prev));
          const tools = m.parts.filter((p) => p.type.startsWith('tool-')) as { type: string; state?: string; errorText?: string; output?: unknown }[];
          if (!body && !tools.length) return null;
          return (
            <div key={m.id} className="fade-in space-y-1.5">
              {body && (
                <div className="space-y-2">
                  {!(mi > 0 && messages[mi - 1].role === 'assistant') && <div className="flex items-center gap-2 text-xs text-text2"><Mark size={16} ring={false} />SQLMentor</div>}
                <div className="rounded-lg border border-line bg-surface px-4 py-3.5 text-[15px]">
                  <Markdown text={body} maxCodeLines={guarded ? 3 : undefined} />
                  {features.speak && voiceOn && (
                    <button className="mt-1 inline-flex text-text2 hover:text-text" aria-label={speaking === m.id ? 'Stop reading' : 'Read aloud'}
                      onClick={() => { if (speaking === m.id) { stopSpeaking(); setSpeaking(null); } else { speak(plainText(body)); setSpeaking(m.id); } }}>
                      {speaking === m.id ? <Square size={13} /> : <Volume2 size={13} />}
                    </button>
                  )}
                </div>
                </div>
              )}
              {tools.map((t, i) => {
                const name = t.type.replace('tool-', '');
                const failed = t.state === 'output-error' || (t.output as { ok?: boolean } | undefined)?.ok === false;
                return <div key={i} className="flex items-center gap-2 rounded-md border border-line bg-accent-soft/70 px-3 py-1 text-xs text-text2"><span className={`h-1.5 w-1.5 rounded-full ${failed ? 'bg-bad' : 'bg-accent'}`} aria-hidden />{failed ? `Could not run “${TOOL_LABEL[name] ?? name}”` : TOOL_LABEL[name] ?? name}</div>;
              })}
            </div>
          );
        })}
        {busy && <div className="flex items-center gap-2 text-xs text-text2" role="status"><Mark size={16} busy ring={false} />Thinking…</div>}
        {aiNote && <div className="rounded-lg bg-warn-soft px-3 py-2 text-xs" role="status">{aiNote}</div>}
        {notices.map((n) => <div key={n.id} className="rounded-lg border border-dashed border-line bg-surface px-3 py-2 text-xs leading-5 text-text2">{n.text}</div>)}
        <div ref={end} />
      </div>

      {(suggestions.length > 0 || localActions.length > 0) && !busy && !locked && (
        <div className="mb-3 mt-2 flex flex-wrap gap-2 border-t border-line pt-3">{[...localActions, ...suggestions].map((s, i) => <button key={i} className="chip !border-accent/40 !bg-accent-soft !text-accent" onClick={() => onSuggest(s)}>{s.label}</button>)}</div>
      )}
      {voiceMsg && <div className="mb-1 text-xs text-text2" role="status">{voiceMsg}</div>}

      <div className="flex items-end gap-2">
        <textarea
          className="max-h-32 min-h-[2.75rem] flex-1 resize-none rounded-lg border border-line bg-surface px-3.5 py-2.5 text-sm outline-none focus:border-accent disabled:opacity-60"
          rows={1} value={text} disabled={locked} aria-label="Message the companion"
          placeholder={locked ? 'Interview in progress…' : 'Message your companion…'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
        />
        {features.listen && voiceOn && !locked && <button className={`btn ${listening ? 'btn-primary' : ''}`} onClick={mic} aria-label={listening ? 'Stop listening' : 'Speak your message'} title="Voice input (uses your browser's speech service)"><Mic size={15} /></button>}
        {busy ? <button className="btn" onClick={onStop} aria-label="Stop"><Square size={15} /></button>
          : <button className="btn btn-primary" onClick={submit} disabled={!text.trim() || locked} aria-label="Send"><Send size={15} /></button>}
      </div>
    </section>
  );
}
