'use client';

import { Timer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { followupFor, type FollowUp, type FollowUpResult } from '@/content/followups';
import type { Exercise } from '@/content/types';
import type { ExecutionClient } from '@/engine/client';
import { buildReport, clock, LENGTHS, remainingMs, type Answer, type InterviewDifficulty, type Length, type Report } from '@/lib/interview';
import Workbench from './Workbench';

export default function InterviewView({
  questions, length, startedAt, client, engineReady, onFinish,
}: {
  questions: Exercise[]; length: Length; difficulty: InterviewDifficulty; startedAt: number;
  client: ExecutionClient; engineReady: boolean;
  onFinish: (report: Report, answers: Answer[], notes: { title: string; notes: string }[], followups: FollowUpResult[]) => void;
}) {
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [notes, setNotes] = useState('');
  const [answered, setAnswered] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [ending, setEnding] = useState(false);
  const [follow, setFollow] = useState<FollowUp | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const followLog = useRef<FollowUpResult[]>([]);
  const usedFollow = useRef(new Set<string>());
  const finished = useRef(false);
  const noteLog = useRef<{ title: string; notes: string }[]>([]);
  const answersRef = useRef<Answer[]>([]);
  const idxRef = useRef(0);
  idxRef.current = idx;

  const notesRef = useRef('');
  // The explanation may be typed after submitting; always keep the latest text for the current question.
  const commitNotes = () => {
    const text = notesRef.current;
    const qid = questions[idxRef.current]?.id;
    answersRef.current = answersRef.current.map((a) => (a.exerciseId === qid ? { ...a, notes: text } : a));
    const title = `Q${idxRef.current + 1}`;
    noteLog.current = [...noteLog.current.filter((n) => n.title !== title), { title, notes: text }];
  };
  const finish = (timedOut: boolean) => {
    if (finished.current) return; // finalize exactly once, whichever path gets here first
    finished.current = true;
    commitNotes();
    client.cancel();
    const used = Math.min(Date.now() - startedAt, LENGTHS[length].minutes * 60_000);
    onFinish(buildReport(questions, answersRef.current, { timedOut, usedMs: used }), answersRef.current, noteLog.current, followLog.current);
  };

  useEffect(() => {
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (remainingMs(startedAt, length, n) === 0) finish(true);
    }, 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const q = questions[idx];
  const left = remainingMs(startedAt, length, now);
  const record = (a: Omit<Answer, 'notes'>) => {
    const full = { ...a, notes };
    answersRef.current = [...answersRef.current.filter((x) => x.exerciseId !== a.exerciseId), full];
    noteLog.current = [...noteLog.current.filter((n) => n.title !== `Q${idx + 1}`), { title: `Q${idx + 1}`, notes }];
    setAnswers(answersRef.current);
  };
  const advance = () => {
    commitNotes();
    if (idx + 1 >= questions.length) return finish(false);
    setIdx(idx + 1); setNotes(''); notesRef.current = ''; setAnswered(false); setFollow(null); setPicked(null);
  };

  return (
    <div className="fade-in flex flex-col gap-4">
      <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2 text-sm">
        <span>Question {idx + 1} of {questions.length}</span>
        <span className={`flex items-center gap-1 font-mono ${left < 120_000 ? 'text-bad' : ''}`} role="timer" aria-label="Time remaining"><Timer size={14} />{clock(left)}</span>
      </div>
      <div>
        <p className="text-[15px] leading-relaxed">{q.prompt}</p>
        {q.rules.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm text-text2">{q.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>}
      </div>
      <Workbench key={q.id} exercise={q} client={client} engineReady={engineReady} mode="interview" submitLabel="Submit answer" disabled={answered}
        onSubmit={({ report, sql }) => { record({ exerciseId: q.id, verdict: report.verdict, passed: report.passed, total: report.total, sql, skipped: false }); setAnswered(true); if (!follow) { const fu = followupFor(q, usedFollow.current); usedFollow.current.add(fu.id); setFollow(fu); } }} />
      {answered && follow && (
        <section ref={(el) => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })} className="fade-in card flex flex-col gap-2 p-3 text-sm" aria-label="Follow-up question">
          <div className="text-xs text-text2">Follow-up · scored separately · answer shown in the report</div>
          <p className="font-medium">{follow.question}</p>
          {follow.code && <pre className="overflow-auto rounded-md bg-muted p-2 font-mono text-[13px]">{follow.code}</pre>}
          <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Follow-up answers">
            {follow.options.map((o, i) => (
              <button key={i} role="radio" aria-checked={picked === i} disabled={picked !== null} className={`card px-3 py-2 text-left hover:border-accent ${picked === i ? 'border-accent bg-muted' : ''}`}
                onClick={() => { setPicked(i); followLog.current = [...followLog.current.filter((r) => r.id !== follow.id), { id: follow.id, kind: follow.kind, question: follow.question, picked: o, correct: follow.options[follow.correctIndex], right: i === follow.correctIndex, explanation: follow.explanation, runChecked: follow.runChecked }]; }}>{o}</button>
            ))}
          </div>
        </section>
      )}
      <label className="text-sm">
        <span className="mb-1 block text-text2">Explain your approach (optional). The interviewer reviews this qualitatively after the interview; it never changes the score.</span>
        <textarea className="w-full rounded-lg border border-line bg-surface p-2 text-sm" rows={2} maxLength={400} value={notes} onChange={(e) => { notesRef.current = e.target.value; setNotes(e.target.value); }} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" onClick={advance} disabled={!answered}>{idx + 1 >= questions.length ? 'Finish interview' : 'Next question'}</button>
        {!answered && <button className="btn" onClick={() => { record({ exerciseId: q.id, verdict: 'skipped', passed: 0, total: q.datasets.length, sql: '', skipped: true }); advance(); }}>Skip</button>}
        {!ending ? <button className="btn btn-ghost ml-auto" onClick={() => setEnding(true)}>End early</button>
          : <span className="ml-auto flex items-center gap-2 text-sm">End now? Unanswered questions score 0. <button className="btn" onClick={() => finish(false)}>End interview</button><button className="btn btn-ghost" onClick={() => setEnding(false)}>Keep going</button></span>}
      </div>
      <p className="text-xs text-text2">No hints or solutions during the interview. {answers.length} answer{answers.length === 1 ? '' : 's'} recorded.</p>
    </div>
  );
}
