'use client';

import { getUserKey } from '@/lib/groqKey';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from 'ai';
import { ArrowLeft, MessagesSquare, Moon, PanelRight, Settings, Sun } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AI_LIMITS } from '@/ai/config';
import type { AppState } from '@/ai/prompt';
import { runTool, type RegistryHost } from '@/ai/registry';
import { DEMOS } from '@/content/demos';
import { schemaSql } from '@/content/setupSql';
import type { ExecutionClient } from '@/engine/client';
import type { FollowUpResult } from '@/content/followups';
import type { Exercise } from '@/content/types';
import { EVENT_PREFIX, evaluationForModel, type Assist } from '@/lib/events';
import { selectInterview, reportForModel, interviewSummary, type Answer, type InterviewDifficulty, type Length, type Report } from '@/lib/interview';
import { contradictsChecker } from '@/lib/guard';
import { pickAny } from '@/lib/select';
import { buildQueue, parsePracticeRequest, topUpWithPatterns, runSummary, type PracticeRequest, type RunResult } from '@/lib/practice';
import { hasActivity, newLog, summarize } from '@/lib/sessionLog';
import type { Suggestion, Workspace } from '@/lib/workspace';
import Companion, { type Notice } from './Companion';
import Mark from './Mark';
import { useTheme } from './theme';
import DemoView from './DemoView';
import ExerciseView from './ExerciseView';
import InterviewConfirm from './InterviewConfirm';
import InterviewView from './InterviewView';
import { useMemory } from './memory';
import QuizView from './QuizView';
import ReportView from './ReportView';
import SettingsPanel from './SettingsPanel';
import StepsView from './StepsView';
import { useExecution } from './useExecution';
import type { Submission } from './Workbench';

const parseAiError = (e: Error | undefined): { code: string; message: string } | null => {
  if (!e) return null;
  try { const j = JSON.parse(e.message); if (j?.message) return { code: String(j.code ?? 'error'), message: String(j.message) }; } catch { /* plain text */ }
  return { code: 'error', message: e.message && e.message.length < 200 ? e.message : 'The AI companion is unavailable right now.' };
};

export default function Session({ initialPrompt, onHome }: { initialPrompt?: string; onHome: () => void }) {
  const memory = useMemory();
  const theme = useTheme();
  const { engine, retry, getClient } = useExecution();
  // Stable facade: the underlying client can be recreated (StrictMode, retry), so resolve it at call time.
  const client = useMemo(() => ({ execute: (r: Parameters<ExecutionClient['execute']>[0]) => getClient().execute(r), cancel: () => getClient().cancel() }) as unknown as ExecutionClient, [getClient]);
  const engineReady = engine.status === 'ready';

  const [workspace, setWorkspaceState] = useState<Workspace>({ kind: 'none' });
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [localActions, setLocalActions] = useState<Suggestion[]>([]);
  const [tab, setTab] = useState<'chat' | 'work'>('chat');
  const [unseenWork, setUnseenWork] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [aiDisabledReason, setAiDisabledReason] = useState<string | null>(null);

  const log = useRef(newLog());
  const noticeId = useRef(0);
  const failures = useRef({ current: 0 });
  const workspaceRef = useRef(workspace);
  const memoryRef = useRef(memory);
  memoryRef.current = memory;
  const extras = useRef<{ assist?: Assist; evaluation?: AppState['evaluation']; interviewReport?: string; studentSql?: string; solutionRevealed: boolean; demo?: { id: string; variant: string } }>({ solutionRevealed: false });
  const attemptsOnExercise = useRef<{ id: string; n: number; assisted: boolean; hints?: number }>({ id: '', n: 0, assisted: false });
  const chatRef = useRef<ReturnType<typeof useChat> | null>(null);
  const pendingApp = useRef<AppState | null>(null);
  const retryNoTools = useRef(false);
  const retriedOnce = useRef(false);
  const explainedOnce = useRef(false);
  // Independent practice run: queued, graded and advanced by plain code. The model is only used when the learner asks.
  const runRef = useRef<{ req: PracticeRequest; queue: Exercise[]; index: number; results: RunResult[]; aiRequests: number; cur: { attempts: number; solved: boolean; assisted: boolean }; lastWrongEvent?: string } | null>(null);
  const [runInfo, setRunInfo] = useState<{ index: number; total: number; label: string } | null>(null);
  const runApi = useRef<{ start: (req: PracticeRequest) => Promise<boolean>; next: (skip: boolean) => void; finish: (already?: boolean) => void }>({ start: async () => false, next: () => {}, finish: () => {} });

  const setWorkspace = useCallback((w: Workspace) => {
    workspaceRef.current = w;
    setWorkspaceState(w);
    extras.current = { solutionRevealed: false, demo: w.kind === 'demo' ? { id: w.demoId, variant: w.variantId ?? DEMOS.find((d) => d.id === w.demoId)?.variants[0].id ?? '' } : undefined };
    if (w.kind === 'exercise') { attemptsOnExercise.current = { id: w.exercise.id, n: 0, assisted: false }; explainedOnce.current = false; }
    if (w.kind === 'demo') { log.current.demos.push(w.demoId); const d = DEMOS.find((x) => x.id === w.demoId); d?.concepts.forEach((c) => log.current.concepts.add(c)); }
    if (w.kind === 'exercise') w.exercise.concepts.forEach((c) => log.current.concepts.add(c));
    setTab('work'); setUnseenWork(true);
  }, []);

  // An identical note (a repeated hint) replaces the previous one instead of stacking.
  const note = useCallback((text: string) => setNotices((n) => (n.length && n[n.length - 1].text === text ? n : [...n.slice(-3), { id: ++noticeId.current, text }])), []);

  const buildAppState = useCallback((): AppState => {
    const w = workspaceRef.current;
    const x = extras.current;
    const screen: AppState['screen'] = w.kind === 'none' ? 'home' : w.kind;
    let exercise: AppState['exercise'];
    if (w.kind === 'exercise') {
      const e = w.exercise;
      exercise = {
        id: e.id, title: e.title, prompt: e.prompt, concepts: e.concepts, difficulty: e.difficulty, source: e.source, verified: e.verified,
        schema: schemaSql(e.tables).slice(0, 1500), hints: e.hints.slice(0, 4), solutionRevealed: x.solutionRevealed, studentSql: x.studentSql?.slice(0, 2000),
      };
    }
    return { screen, exercise, evaluation: w.kind === 'exercise' ? x.evaluation : undefined, assist: x.assist, demo: x.demo, interviewReport: x.interviewReport };
  }, []);

  const host: RegistryHost = useMemo(() => ({
    setWorkspace, setSuggestions,
    execute: (r) => client.execute(r),
    get seen() { return memoryRef.current.seen; },
    get recent() { return memoryRef.current.recent; },
    listGenerated: () => memoryRef.current.listGenerated(),
    saveGenerated: (g) => memoryRef.current.saveGenerated(g),
    failures: failures.current,
    locked: () => workspaceRef.current.kind === 'interview',
  }), [client, setWorkspace]);

  const transport = useMemo(() => new DefaultChatTransport({
    api: '/api/chat',
    // Personal Groq key (this tab only) rides in a header when the learner has set one; otherwise the shared AI is used.
    headers: (): Record<string, string> => { const k = getUserKey(); return k ? { 'x-groq-key': k } : {}; },
    // The snapshot taken in send() is used for the first request of a turn; tool continuations rebuild fresh state.
    prepareSendMessagesRequest: ({ messages }) => {
      const appState = pendingApp.current ?? buildAppState();
      pendingApp.current = null;
      const noTools = retryNoTools.current; retryNoTools.current = false;
      return { body: { messages: messages.slice(-AI_LIMITS.historyMessages), appState, ...(noTools ? { noTools: true } : {}) } };
    },
  }), [buildAppState]);

  const chat = useChat({
    transport,
    // Bounded: at most N client-tool round trips per user message (counted from step markers).
    sendAutomaticallyWhen: ({ messages }) => {
      if (!lastAssistantMessageIsCompleteWithToolCalls({ messages })) return false;
      const last = messages[messages.length - 1];
      const steps = last.parts.filter((p) => p.type === 'step-start').length;
      return steps <= AI_LIMITS.maxAutoContinuations;
    },
    onToolCall: ({ toolCall }) => {
      if (toolCall.dynamic) return;
      const name = toolCall.toolName as string;
      if (name === 'remember_profile') return; // executed on the server
      void (async () => {
        const r = await runTool(name, toolCall.input, host);
        const c = chatRef.current;
        if (!c) return;
        // Not awaited inside onToolCall; results are fed back to the model by sendAutomaticallyWhen.
        if (r.ok) void (c.addToolOutput as (a: unknown) => unknown)({ tool: name, toolCallId: toolCall.toolCallId, output: r.output });
        else void (c.addToolOutput as (a: unknown) => unknown)({ tool: name, toolCallId: toolCall.toolCallId, state: 'output-error', errorText: r.error });
      })();
    },
  });
  chatRef.current = chat;

  const aiErr = parseAiError(chat.error);
  // The anonymous sign-in can still be in flight when the very first message goes out: wait and retry (bounded, 4 tries).
  const authRetries = useRef(0);
  useEffect(() => {
    if (!chat.error || aiErr?.code !== 'unauthenticated' || authRetries.current >= 4) return;
    authRetries.current += 1;
    const t = setTimeout(() => { chat.clearError(); void chat.regenerate(); }, 1200);
    return () => clearTimeout(t);
  }, [chat.error]); // eslint-disable-line react-hooks/exhaustive-deps
  // Bounded recovery: an unusable tool call is retried ONCE as plain text (no tools); after that the friendly error stays.
  useEffect(() => {
    if (!chat.error || retriedOnce.current || !/unusable action/i.test(chat.error.message)) return;
    retriedOnce.current = true; retryNoTools.current = true;
    chat.clearError();
    void chat.regenerate();
  }, [chat.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const aiNote = aiErr ? (/still work/i.test(aiErr.message) ? aiErr.message : `${aiErr.message} Practice and demos still work.`) : aiDisabledReason;
  const busy = chat.status === 'submitted' || chat.status === 'streaming';
  const pendingReview = useRef<string | null>(null);
  const aiBlocked = aiErr && ['user_quota', 'global_quota', 'not_configured', 'unauthenticated'].includes(aiErr.code);

  // A learning event that arrives while the AI is still replying is held (latest wins) and sent when it is idle.
  const queuedEvent = useRef<string | null>(null);
  const send = useCallback((text: string, opts?: { event?: boolean }) => {
    if (busy) { if (opts?.event) queuedEvent.current = text; return; }
    if (!opts?.event) {
      const run = runRef.current;
      if (run && /^\s*(next|skip|move on|another one|next one)\W*$/i.test(text)) { runApi.current.next(!run.cur.solved); return; }
      if (run && /^\s*(finish|end|stop|i'?m done)\b.{0,20}$/i.test(text)) { runApi.current.finish(); return; }
      const req = workspaceRef.current.kind === 'interview' ? null : parsePracticeRequest(text);
      if (req) { chatRef.current?.setMessages((m) => [...m, { id: `u-${Date.now()}`, role: 'user', parts: [{ type: 'text', text }] } as UIMessage]); void runApi.current.start(req); return; }
      setLocalActions([]);
    }
    if (runRef.current) runRef.current.aiRequests += 1;
    failures.current.current = 0; retriedOnce.current = false;
    if (chat.error) chat.clearError();
    pendingApp.current = buildAppState();
    void chat.sendMessage({ text: opts?.event ? EVENT_PREFIX + text : text });
    extras.current.assist = undefined; extras.current.interviewReport = undefined;
  }, [busy, chat, buildAppState]);

  // Trust the checker, not the sentence: a reply to a WRONG submission that claims success is flagged, with evidence and another try.
  useEffect(() => {
    if (busy) return;
    const ms = chat.messages as UIMessage[];
    const last = ms[ms.length - 1]; const prev = ms[ms.length - 2];
    if (!last || last.role !== 'assistant' || !prev || prev.role !== 'user') return;
    const pt = prev.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
    if (!/^\[app-event\] Submitted an answer: (?!correct)/.test(pt)) return;
    const body = last.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
    if (!contradictsChecker(body) || explainedOnce.current) return;
    explainedOnce.current = true;
    const ev = extras.current.evaluation;
    note(`The checker found this answer wrong, so please disregard any claim above that it is correct.${ev ? ` Evidence: ${ev.feedback.slice(1, 3).join(' ')}` : ''}`);
    setLocalActions([{ label: 'Another explanation', prompt: '__another__' }, { label: 'Small hint', prompt: '__hint__' }, { label: 'Let me try again', prompt: '__retry__' }]);
  }, [busy, chat.messages, note]);

  // First message of the session, once.
  useEffect(() => {
    if (busy || !queuedEvent.current) return;
    const t = queuedEvent.current; queuedEvent.current = null;
    sendRef.current(t, { event: true });
  }, [busy]);

  // Deferred and cancelled on cleanup so React Strict Mode's mount/unmount/mount cannot drop or double-send it.
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    if (!initialPrompt) return;
    const t = setTimeout(() => sendRef.current(initialPrompt), 0);
    return () => clearTimeout(t);
  }, [initialPrompt]);

  // Persist the session summary when the page is hidden, and on explicit exit.
  const persist = useCallback(() => {
    if (!hasActivity(log.current)) return;
    memoryRef.current.saveSession({ startedAt: log.current.startedAt, ...summarize(log.current) });
  }, []);
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') persist(); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [persist]);

  // ---- deterministic app events -------------------------------------------------
  const onSubmit = (e: Exercise) => ({ report, sql }: Submission) => {
    const solved = report.verdict === 'accepted';
    const a = attemptsOnExercise.current;
    a.n += 1;
    const assisted = a.assisted || extras.current.solutionRevealed;
    log.current.attempts.push({ title: e.title, verdict: report.verdict, solved, assisted, verified: e.verified });
    memory.recordAttempt({ exerciseId: e.id, source: e.source, verified: e.verified, mode: 'practice', concepts: e.concepts, verdict: report.verdict, solved, assisted });
    const ev = evaluationForModel(report);
    ev.feedback = [`Attempt ${a.n} on this exercise${assisted ? ' (help was used)' : ''}.`, ...ev.feedback].slice(0, 6);
    extras.current.evaluation = ev;
    extras.current.studentSql = sql;
    const run = runRef.current;
    if (run && run.queue[run.index]?.id === e.id) {
      run.cur.attempts += 1; run.cur.assisted = assisted;
      if (report.verdict === 'cancelled' || report.verdict === 'internal_error') return;
      if (solved) {
        run.cur.solved = true;
        const last = run.index + 1 >= run.queue.length;
        note(`Correct${assisted ? ' (with help)' : ''}. ${run.index + 1} of ${run.queue.length} done.`);
        setLocalActions([{ label: last ? 'Finish' : 'Next question', prompt: last ? '__finish__' : '__next__' }, ...(aiBlocked ? [] : [{ label: 'Ask AI about this', prompt: '__ask_ai_solved__' }])]);
        return;
      }
      run.lastWrongEvent = `Submitted an answer: ${report.verdict.replace('_', ' ')} (${report.passed}/${report.total})\nRespond ONLY about this submission: compare the learner's query with the CHECKER RESULT (${ev.feedback.slice(1, 4).join(' ')}). Ignore earlier topics.`;
      setLocalActions([{ label: 'Small hint', prompt: '__hint__' }, ...(aiBlocked ? [] : [{ label: run.cur.attempts >= 3 ? 'Ask AI why (suggested)' : 'Ask AI why', prompt: '__ask_ai__' }]), { label: 'Try again', prompt: '__retry__' }, { label: 'Skip', prompt: '__skip__' }]);
      return;
    }
    // Contextual follow-ups appear only after a wrong answer, and each one runs real app behaviour.
    setLocalActions(!solved && report.verdict === 'wrong_answer' && !aiBlocked
      ? [{ label: 'Small hint', prompt: '__hint__' }, { label: 'Explain why', prompt: '__walk__' }, { label: 'Let me try again', prompt: '__retry__' }] : []);
    if (aiBlocked || report.verdict === 'cancelled' || report.verdict === 'internal_error') return;
    send(`Submitted an answer: ${solved ? 'correct' : report.verdict.replace('_', ' ')} (${report.passed}/${report.total})${solved ? '' : `\nRespond ONLY about this submission: compare the learner's query with the CHECKER RESULT (${ev.feedback.slice(1, 4).join(' ')}). Ignore earlier topics.`}`, { event: true });
  };

  const onAssist = (e: Exercise) => (level: Assist) => {
    attemptsOnExercise.current.assisted = true;
    extras.current.assist = level;
    if (aiBlocked || busy || (runRef.current && level === 'hint')) {
      // Free built-in hint: built-in hint, labelled as app content, not AI.
      // Each request moves to the next built-in hint; once they run out the last one is simply shown again (note() dedupes it).
      const at = attemptsOnExercise.current; const hi = Math.min(at.hints ?? 0, e.hints.length - 1); at.hints = (at.hints ?? 0) + 1;
      const hint = e.hints[hi];
      note(hint ? `Hint: ${hint}` : 'The AI companion is unavailable and this exercise has no built-in hints.');
      return;
    }
    send(level === 'hint' ? 'Asked for a small hint' : level === 'concept' ? 'Asked for the concept explained' : 'Asked to be walked through the mistake', { event: true });
  };

  const onRunError = (message: string, sql: string) => {
    extras.current.studentSql = sql;
    extras.current.evaluation = { verdict: 'execution_error', passed: 0, total: 0, feedback: [], error: message.slice(0, 300) };
    if (!aiBlocked) setLocalActions([{ label: 'Explain this error', prompt: '__explain_error__' }]);
  };

  const onSuggest = (s: Suggestion) => {
    if (s.prompt === '__explain_error__') { extras.current.assist = 'explain_error'; setLocalActions([]); return send('Asked what the SQL error means', { event: true }); }
    if (s.prompt === '__hint__' || s.prompt === '__walk__') {
      const w = workspaceRef.current; if (!runRef.current) setLocalActions([]);
      if (w.kind === 'exercise') onAssist(w.exercise)(s.prompt === '__hint__' ? 'hint' : 'walkthrough');
      return;
    }
    if (s.prompt === '__next__' || s.prompt === '__skip__') { setLocalActions([]); return runApi.current.next(s.prompt === '__skip__'); }
    if (s.prompt === '__finish__') { setLocalActions([]); return runApi.current.finish(); }
    if (s.prompt === '__ask_ai__' && runRef.current?.lastWrongEvent) { setLocalActions([]); return send(runRef.current.lastWrongEvent, { event: true }); }
    if (s.prompt === '__ask_ai_solved__') { setLocalActions([]); return send('Explain why my solution works and whether there is a better approach'); }
    if (s.prompt.startsWith('__more__')) { const [, c, d] = s.prompt.split(':'); const base = lastReq.current; if (base) runApi.current.start({ ...base, count: Number(c) || base.count, difficulty: (d || base.difficulty) as PracticeRequest['difficulty'] }); return; }
    if (s.prompt === '__another__') { setLocalActions([]); explainedOnce.current = true; const ev = extras.current.evaluation; return send(`Submitted an answer: ${ev?.verdict?.replace('_', ' ') ?? 'wrong answer'} (${ev?.passed ?? 0}/${ev?.total ?? 0})\nThe previous explanation was unreliable. Re-diagnose ONLY from the CHECKER RESULT (${(ev?.feedback ?? []).slice(1, 4).join(' ')}) and never say the answer is correct.`, { event: true }); }
    if (s.prompt === '__retry__') { setLocalActions([]); (document.querySelector('.cm-content') as HTMLElement | null)?.focus(); return; }
    setSuggestions([]); send(s.prompt);
  };

  const startInterview = (length: Length, difficulty: InterviewDifficulty) => {
    if (!engineReady) return;
    const questions = selectInterview({ length, difficulty, seen: memory.seen, recent: memory.recent });
    if (!questions.length) return note('No interview questions are available.');
    setWorkspace({ kind: 'interview', questions, length, difficulty, startedAt: Date.now(), key: Date.now() });
    setSuggestions([]);
  };

  const finishInterview = (length: Length, difficulty: InterviewDifficulty) => (report: Report, _answers: Answer[], notes: { title: string; notes: string }[], followups: FollowUpResult[]) => {
    for (const it of report.items) {
      const solved = it.correct;
      memory.recordAttempt({ exerciseId: it.exercise.id, source: 'bank', verified: true, mode: 'interview', concepts: it.exercise.concepts, verdict: it.answer?.verdict ?? 'not_reached', solved, assisted: false });
      log.current.attempts.push({ title: it.exercise.title, verdict: it.answer?.verdict ?? 'not_reached', solved, assisted: false, verified: true });
      it.exercise.concepts.forEach((c) => log.current.concepts.add(c));
    }
    memory.recordInterview({ length, difficulty, score: report.score, total: report.total, questionIds: report.items.map((i) => i.exercise.id), weak: report.weak, strong: report.strong });
    setWorkspace({ kind: 'report', report, length, difficulty, followups, notes, key: Date.now() });
    extras.current.interviewReport = reportForModel(report, notes, followups);
    // The report above is always the verified result. The AI review is a bonus: if it cannot be produced, say the verified summary instead.
    if (aiBlocked) say(interviewSummary(report));
    else { pendingReview.current = interviewSummary(report); send(`Interview finished: ${report.score}/${report.total}`, { event: true }); }
  };

  const practiceOffline = () => {
    const e = pickAny({ seen: memory.seen, recent: memory.recent });
    if (e) setWorkspace({ kind: 'exercise', exercise: e, key: Date.now() });
  };

  const lastReq = useRef<PracticeRequest | null>(null);
  const say = (text: string) => chatRef.current?.setMessages((m) => [...m, { id: `a-${Date.now()}-${m.length}`, role: 'assistant', parts: [{ type: 'text', text }] } as UIMessage]);
  // If the AI review of a finished interview fails, show the verified summary instead; if it succeeds, drop it.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (chat.error && pendingReview.current) { say(pendingReview.current); pendingReview.current = null; }
    if (wasBusy.current && !busy && !chat.error) pendingReview.current = null;
    wasBusy.current = busy;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, chat.error]);
  const openRunQuestion = (i: number) => {
    const run = runRef.current; if (!run) return;
    run.index = i; run.cur = { attempts: 0, solved: false, assisted: false }; run.lastWrongEvent = undefined;
    setNotices([]);
    setRunInfo({ index: i, total: run.queue.length, label: run.req.label });
    setWorkspace({ kind: 'exercise', exercise: run.queue[i], key: Date.now() });
    setSuggestions([]); setLocalActions([]);
  };
  runApi.current.start = async (req) => {
    let queue = buildQueue(req, { seen: memory.seen, solved: memory.solved, failed: memory.failed, recent: memory.recent });
    // Bank too thin for this topic? Top up with verified pattern instances (fresh scenarios, still checked by the engine).
    if (queue.length < req.count) queue = [...queue, ...(await topUpWithPatterns(req, req.count - queue.length, queue, (r) => client.execute(r)))];
    if (!queue.length) { say(`I don't have questions for "${req.label}" yet. Try a broader topic, or ask me to generate one (those are labelled experimental).`); return true; }
    lastReq.current = req;
    runRef.current = { req, queue, index: 0, results: [], aiRequests: 0, cur: { attempts: 0, solved: false, assisted: false } };
    const fresh = queue.filter((q) => q.pattern).length;
    const short = (queue.length < req.count ? ` I could only build ${queue.length} for this.` : '') + (fresh ? ` ${fresh} ${fresh === 1 ? 'is' : 'are'} freshly generated.` : '');
    say(`Starting ${queue.length} ${req.label} question${queue.length === 1 ? '' : 's'}.${short} I'll check each answer and stay quiet unless you ask for help.`);
    openRunQuestion(0);
    return true;
  };
  runApi.current.next = (skip) => {
    const run = runRef.current; if (!run) return;
    const e = run.queue[run.index];
    const c = run.cur;
    run.results.push({ id: e.id, title: e.title, concepts: e.concepts, attempts: c.attempts, outcome: c.solved ? (c.assisted ? 'helped' : 'solved') : skip && c.attempts === 0 ? 'skipped' : c.attempts > 0 ? 'unsolved' : 'skipped' });
    if (skip && !c.solved) memory.recordAttempt({ exerciseId: e.id, source: 'bank', verified: true, mode: 'practice', concepts: e.concepts, verdict: 'skipped', solved: false, assisted: false });
    if (run.index + 1 >= run.queue.length) return runApi.current.finish(true);
    openRunQuestion(run.index + 1);
  };
  runApi.current.finish = (already) => {
    const run = runRef.current; if (!run) return;
    if (!already) {
      const e = run.queue[run.index]; const c = run.cur;
      if (!run.results.some((r) => r.id === e.id) && (c.attempts > 0 || c.solved)) run.results.push({ id: e.id, title: e.title, concepts: e.concepts, attempts: c.attempts, outcome: c.solved ? (c.assisted ? 'helped' : 'solved') : 'unsolved' });
    }
    const sum = runSummary(run.req.label, run.results, run.queue.length, run.aiRequests);
    setNotices([]); // stale per-question notes must not appear after (below) the summary
    say(sum.text);
    runRef.current = null; setRunInfo(null);
    const req = run.req;
    setLocalActions([
      ...(aiBlocked ? [] : [{ label: 'What should I practise next?', prompt: 'What should I practise next, based on how this went?' }]),
      { label: `${req.count} more`, prompt: `__more__:${req.count}:${req.difficulty ?? ''}` },
      ...(req.difficulty !== 'hard' ? [{ label: 'Harder', prompt: `__more__:${req.count}:${req.difficulty === 'easy' ? 'medium' : 'hard'}` }] : []),
    ]);
  };

  const endSession = () => { persist(); onHome(); };
  const w = workspace;
  const interviewing = w.kind === 'interview';

  const workspaceEl = (() => {
    switch (w.kind) {
      case 'demo': return <DemoView key={w.key} demoId={w.demoId} variantId={w.variantId} client={client} engineReady={engineReady}
        onVariant={(v) => { extras.current.demo = { id: w.demoId, variant: v }; }}
        onPredicted={(correct) => { log.current.questions.push({ concept: w.demoId, correct }); if (!aiBlocked && !correct) setLocalActions([{ label: 'Show another example', prompt: 'Show me a different example of this' }]); if (!aiBlocked) send(`Predicted the ${w.demoId} demo outcome: ${correct ? 'correct' : 'incorrect'}`, { event: true }); }} />;
      case 'exercise': return <ExerciseView key={w.key} exercise={w.exercise} reason={w.reason} client={client} engineReady={engineReady}
        onSubmit={onSubmit(w.exercise)} onAssist={onAssist(w.exercise)} onRunError={onRunError}
        onReveal={() => { extras.current.solutionRevealed = true; attemptsOnExercise.current.assisted = true; }}
        run={runInfo ? { ...runInfo, onSkip: () => runApi.current.next(true), onEnd: () => runApi.current.finish() } : undefined} />;
      case 'quiz': return <QuizView key={w.key} quiz={w.quiz} onAnswered={(correct, picked) => {
        log.current.questions.push({ concept: w.quiz.concept, correct }); log.current.concepts.add(w.quiz.concept);
        if (!aiBlocked && !correct) setLocalActions([{ label: 'Explain why', prompt: 'Explain why that answer is wrong' }]);
        if (!aiBlocked) send(`Answered the check question ${correct ? 'correctly' : 'incorrectly'}: "${picked.slice(0, 80)}"`, { event: true });
      }} />;
      case 'steps': return <StepsView key={w.key} title={w.title} steps={w.steps} />;
      case 'interview-confirm': return <InterviewConfirm key={w.key} length={w.length} difficulty={w.difficulty} note={w.note} onStart={startInterview} disabled={!engineReady} />;
      case 'interview': return <InterviewView key={w.key} questions={w.questions} length={w.length} difficulty={w.difficulty} startedAt={w.startedAt} client={client} engineReady={engineReady} onFinish={finishInterview(w.length, w.difficulty)} />;
      case 'report': return <ReportView key={w.key} report={w.report} followups={w.followups} notes={w.notes} onPractice={(p) => { setWorkspaceState({ kind: 'none' }); workspaceRef.current = { kind: 'none' }; send(p); }} />;
      default: return null;
    }
  })();

  const hasWork = w.kind !== 'none';
  const fallback = aiBlocked && !hasWork;

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4">
        <button className="btn btn-ghost" onClick={endSession} aria-label="End session and go home" title="End session"><ArrowLeft size={16} /></button>
        <Mark size={22} busy={busy} ring={false} />
        <span className="font-display text-lg font-semibold">SQLMentor</span>
        {engine.status === 'failed' && <button className="btn ml-2 text-xs" onClick={retry}>Retry</button>}
        <button className="btn btn-ghost ml-auto" onClick={() => theme.set(theme.dark ? 'light' : 'dark')} aria-label="Toggle color theme">{theme.dark ? <Sun size={17} /> : <Moon size={17} />}</button>
        <button className="btn btn-ghost" onClick={() => setShowSettings(true)} aria-label="Settings"><Settings size={17} /></button>
      </header>

      {hasWork && (
        <div className="flex border-b border-line lg:hidden" role="tablist">
          <button role="tab" aria-selected={tab === 'chat'} className={`flex-1 py-2 text-sm ${tab === 'chat' ? 'border-b-2 border-accent font-medium' : 'text-text2'}`} onClick={() => setTab('chat')}><MessagesSquare className="mr-1 inline" size={14} />Companion</button>
          <button role="tab" aria-selected={tab === 'work'} className={`flex-1 py-2 text-sm ${tab === 'work' ? 'border-b-2 border-accent font-medium' : 'text-text2'}`} onClick={() => { setTab('work'); setUnseenWork(false); }}><PanelRight className="mr-1 inline" size={14} />Workspace{unseenWork && tab === 'chat' ? ' •' : ''}</button>
        </div>
      )}

      <main className={`min-h-0 flex-1 ${hasWork ? 'lg:grid lg:grid-cols-[minmax(320px,400px)_1fr]' : ''}`}>
        <div className={`h-full min-h-0 p-3 ${hasWork ? (tab === 'chat' ? 'block' : 'hidden lg:block') : 'mx-auto block max-w-2xl'} ${hasWork ? 'bg-panel lg:border-r lg:border-line lg:p-4' : ''}`}>
          <Companion messages={chat.messages as UIMessage[]} busy={busy} locked={interviewing} aiNote={aiNote} notices={notices} suggestions={suggestions} localActions={localActions}
            onSend={(t) => send(t)} onStop={() => chat.stop()} onSuggest={onSuggest} />
        </div>
        {hasWork && (
          <div className={`min-h-0 overflow-y-auto p-4 sm:p-6 ${tab === 'work' ? 'block' : 'hidden lg:block'}`}>
            <div className="mx-auto max-w-3xl">{workspaceEl}</div>
          </div>
        )}
      </main>

      {fallback && (
        <div className="border-t border-line p-3 text-center text-sm">
          <span className="mr-2 text-text2">AI is unavailable, but you can still:</span>
          <button className="btn mr-2" onClick={practiceOffline}>Practise a question</button>
          {DEMOS.slice(0, 3).map((d) => <button key={d.id} className="btn mr-2" onClick={() => setWorkspace({ kind: 'demo', demoId: d.id, key: Date.now() })}>{d.title}</button>)}
        </div>
      )}
      {showSettings && <SettingsPanel onClose={() => setShowSettings(false)} />}
    </div>
  );
}
