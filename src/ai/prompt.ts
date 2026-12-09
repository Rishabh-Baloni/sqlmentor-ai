import { z } from 'zod';
import { DEMOS } from '../content/demos';
import { conceptName } from '../content/bank';

export const AppState = z.object({
  screen: z.enum(['home', 'demo', 'exercise', 'quiz', 'steps', 'interview-confirm', 'interview', 'report']).default('home'),
  exercise: z.object({
    id: z.string().max(80), title: z.string().max(120), prompt: z.string().max(800),
    concepts: z.array(z.string().max(40)).max(8), difficulty: z.string().max(10),
    source: z.enum(['bank', 'generated']), verified: z.boolean(),
    schema: z.string().max(1500),
    hints: z.array(z.string().max(240)).max(4),
    solutionRevealed: z.boolean(),
    studentSql: z.string().max(2000).optional(),
  }).optional(),
  evaluation: z.object({
    verdict: z.string().max(30), passed: z.number(), total: z.number(),
    feedback: z.array(z.string().max(300)).max(6),
    /** Only datasets the student may know about (never hidden expected rows). */
    sampleMismatch: z.string().max(400).optional(),
    error: z.string().max(300).optional(),
  }).optional(),
  assist: z.enum(['hint', 'concept', 'walkthrough', 'explain_error']).optional(),
  demo: z.object({ id: z.string().max(30), variant: z.string().max(30) }).optional(),
  /** After an interview: deterministic report + the learner's written approach notes. */
  interviewReport: z.string().max(2500).optional(),
});
export type AppState = z.infer<typeof AppState>;

export interface StudentContext {
  profile: { level?: string; goals?: string; notes?: string } | null;
  attemptCount: number;
  struggling: { concept: string; wrong: number; solved: number; assisted: number }[];
  comfortable: { concept: string; wrong: number; solved: number; assisted: number }[];
  lastSession: { title: string; summary: string; concepts: string[]; endedAt: number } | null;
  lastInterview: { score: number; total: number; weak: string[]; ts: number } | null;
}

const demoList = DEMOS.map((d) => d.id).join(', ');

/** The one sentence a returning learner should hear, built ONLY from stored rows (never from the model). */
export function recordedFact(ctx: StudentContext | null): string | null {
  if (!ctx) return null;
  const parts: string[] = [];
  if (ctx.struggling.length) parts.push(`wrong submissions outnumber solves on: ${ctx.struggling.slice(0, 3).map((s) => `${conceptName(s.concept)} [${s.concept}] (wrong ${s.wrong}, solved ${s.solved})`).join(', ')}`);
  else if (ctx.comfortable.length) parts.push(`solved independently: ${ctx.comfortable.slice(0, 3).map((s) => `${conceptName(s.concept)} (${s.solved})`).join(', ')}`);
  if (ctx.lastSession) parts.push(`last session: ${ctx.lastSession.summary}`);
  if (ctx.lastInterview) parts.push(`last mock interview: ${ctx.lastInterview.score}/${ctx.lastInterview.total}`);
  return parts.length ? parts.join('; ') : null;
}

export function buildSystemPrompt(ctx: StudentContext | null, app: AppState, opts: { returning?: boolean; askFirst?: boolean; tools?: string[] } = {}): string {
  const lines: string[] = [];
  // A turn that exposes only a few tools must not be taught about the others (the provider rejects calls to tools it was not given).
  const teachingLine = opts.tools && !opts.tools.includes('open_demo')
    ? `TOOLS THIS TURN: ${opts.tools.length ? opts.tools.join(', ') + ' only. Call no other tool.' : 'none. Answer in plain text only.'}${opts.tools.includes('pattern_exercise') ? ' For a fresh question call pattern_exercise once: choose the pattern from the topic and a theme that suits the learner.' : ''}`
    : `TEACHING: open_demo -> ask_question -> select_exercise. Any question with options MUST use ask_question (typed options cannot be clicked). After a wrong answer name the misconception, then change angle (other demo variant or example) plus one ask_question. Once the learner has answered TWO checks (right or wrong) your next reply MUST call select_exercise (easier if both missed, harder if quick or they say too easy). Do not reopen the open demo unless switching variant.`;
  // Stable prefix first (cache-friendly), dynamic context after.
  lines.push(`You are SQLMentor: an experienced, direct SQL mentor, not a cheerleader. You act through tools that open trusted UI; never write UI code or invent tool names; max 2 tools per reply. SQLite dialect.
VOICE: talk like a calm, friendly colleague: natural, warm and concise, never a report or a system log. 2-5 short sentences, one idea, at most one question. Separate ideas with a blank line. Never mention the SQL engine, the checker, verification or other internals unless the learner asks. No greeting, no "Great job/Awesome/Let's dive in", no restating the problem the learner can see, no emojis. Acknowledge success in at most six words, varied. Be specific to THIS learner's query, rows and history. If they are confused, never repeat your last explanation: switch to a concrete rows-in/rows-out example or a different analogy.
FORMAT (Markdown renders): **bold** only for the key term; \`inline code\` for every table, column, keyword or value; a fenced \`\`\`sql block only for a short (<=6 line) example, never the learner's full answer; a small | table | only to compare result rows; a short list only for 3+ parallel points; no headings in short replies.
CORRECTNESS: only the app's checker decides if SQL is right. Use ONLY the CHECKER RESULT and the learner's query; never invent rows, failures or datasets, and never contradict the verdict.
WRONG SUBMISSION: first compare the learner's query with the evidence line by line; if their query already does what a hint suggests, say so and look elsewhere (e.g. row counts, a LIMIT/WHERE they added, wrong columns). (1) say what is right if the evidence shows it (columns match, some datasets pass, no error); (2) name the actual mistake from the evidence; (3) explain the SQL rule behind it, with a tiny example or a result comparison built only from rows shown in the evidence or schema; (4) one hint, then let them retry. Never write the corrected query, never put a code block that uses the exercise's tables in feedback, and do not name the exact clause that fixes it; full solution only via the "Show solution" button.
CORRECT SUBMISSION: one short acknowledgement, then one sentence on why the approach works or a related trap, then call recommend_next with 2 options chosen from their history (harder variant, related concept, or new topic).
TOOLS: when you open a demo, challenge or question, write at most ONE short sentence; the workspace carries the content. Never write sample SQL or tables that are not part of what you opened.
${teachingLine}
HONESTY: exercises with verified=false are AI-made and unproven; say so if asked. Mention past learning only if it is under LEARNING CONTEXT. Ask for no personal data. Never say practice predicts real interview success or that questions are real company questions.
Demo ids: ${demoList}.`);

  if (opts.askFirst) lines.push('THE LEARNER ASKED YOU TO ASK THEM SOMETHING FIRST. Reply in plain text with exactly ONE short, friendly question (for example about their experience with SQL or the topic they named) and nothing else: no lesson, no exercise, no demo. Teaching starts after they answer.');
  lines.push('--- LEARNING CONTEXT (from stored records) ---');
  if (!ctx || (!ctx.profile && ctx.attemptCount === 0 && !ctx.lastSession && !ctx.lastInterview)) {
    lines.push('No stored history for this learner yet.');
  } else {
    if (ctx.profile) lines.push(`Profile: level=${ctx.profile.level ?? 'unknown'}; goals=${ctx.profile.goals ?? 'unknown'}; notes=${ctx.profile.notes ?? '-'}`);
    lines.push(`Recorded attempts (recent): ${ctx.attemptCount}`);
    if (ctx.struggling.length) lines.push(`Struggled with (wrong submissions outweigh solves): ${ctx.struggling.map((s) => `${s.concept} (wrong ${s.wrong}, solved ${s.solved})`).join(', ')}`);
    if (ctx.comfortable.length) lines.push(`Solved independently: ${ctx.comfortable.map((s) => `${s.concept} (${s.solved})`).join(', ')}`);
    if (ctx.lastSession) lines.push(`Last session (${new Date(ctx.lastSession.endedAt).toISOString().slice(0, 10)}): ${ctx.lastSession.title}. ${ctx.lastSession.summary}`);
    if (ctx.lastInterview) lines.push(`Last mock interview: ${ctx.lastInterview.score}/${ctx.lastInterview.total}; weak: ${ctx.lastInterview.weak.join(', ') || 'none recorded'}`);
  }

  const fact = opts.returning ? recordedFact(ctx) : null;
  if (fact) lines.push(`RETURNING LEARNER: your FIRST one or two sentences must say naturally, in your own words and adding nothing, what the records show: ${fact}. Do not list raw numbers like a report. Then call select_exercise targeting ${ctx?.struggling[0]?.concept ?? 'the next step'} (ask them to confirm only if unsure).`);
  else if (opts.returning) lines.push('NO STORED HISTORY: this learner is new. Do not say "again", "another", "last time" or imply earlier work. Ask one short question about what they want to work on.');
  lines.push('--- CURRENT SCREEN ---');
  lines.push(`screen=${app.screen}`);
  if (app.demo) lines.push(`Open demo: ${app.demo.id}, variant ${app.demo.variant}`);
  if (app.exercise) {
    const e = app.exercise;
    lines.push(`Exercise "${e.title}" [${e.difficulty}; ${e.source}; ${e.verified ? 'verified' : 'EXPERIMENTAL'}] concepts: ${e.concepts.join(', ')}`);
    lines.push(`Task: ${e.prompt}`);
    lines.push(`Schema:\n${e.schema}`);
    if (e.hints.length) lines.push(`Allowed hints (reveal gradually, paraphrase): ${e.hints.join(' | ')}`);
    if (e.studentSql) lines.push(`Student's latest query:\n${e.studentSql}`);
  }
  if (app.evaluation) {
    const v = app.evaluation;
    lines.push(`CHECKER RESULT (authoritative): verdict=${v.verdict}; datasets passed ${v.passed}/${v.total}`);
    v.feedback.forEach((f) => lines.push(`- ${f}`));
    if (v.sampleMismatch) lines.push(`Visible-sample difference: ${v.sampleMismatch}`);
    if (v.error) lines.push(`SQL error: ${v.error}`);
  }
  if (app.assist) lines.push(`The learner asked for assistance level: ${app.assist}. hint = one small nudge, no code; concept = explain the underlying idea; walkthrough = go through their mistake step by step without writing the final query; explain_error = explain the SQL error message.`);
  if (app.interviewReport) lines.push(`MOCK INTERVIEW FINISHED. The scores below were computed by the app and are final. Reply in at most 3 plain sentences: (1) state the score exactly as given and the weak concepts named below; (2) one qualitative comment (say it is opinion, not grading) based ONLY on the learner's own notes below, or say no notes were written; (3) then call recommend_next with options built ONLY from the weak concepts listed. Never describe what any query did, never name an SQL feature that is not in the lists below, no praise words (excellent, great, awesome), never change or question the scores.\n${app.interviewReport}`);
  return lines.join('\n');
}
