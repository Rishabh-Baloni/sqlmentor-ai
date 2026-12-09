# SQLMentor AI

Live: https://sqlmentor-ai.vercel.app

An AI companion that teaches SQL by doing. You say what you want in plain language ("Teach me LEFT JOIN", "Give me 20 medium join questions", "Interview me", "Help me revise my weak concepts") and the companion responds with the right interactive component: a live demo, a SQL workspace, a quick check, a step-by-step walkthrough or a timed mock interview.

## What makes it different from a SQL course
There is no curriculum, dashboard, streak or page tree. A home screen with one input, then one continuous session: a conversation next to a single workspace that the AI (or you) switches between. The AI decides what to open; **a deterministic engine decides whether your SQL is correct**, and the AI is only used when explanation or personalisation helps.

## How it works
```
Browser ── SQLite (WASM, Web Worker): runs and grades queries, builds and verifies practice questions
   │ events: submissions, hints, interview results
   ▼
/api/chat (Next.js route) ── verifies identity ── quota gate ── Groq via Vercel AI SDK (tool calling)
   │ tool calls: allowlisted, schema-validated on server and again in the browser
   ▼
Convex: anonymous auth, attempts, session summaries, interviews, usage counters
```
- **Agentic tool calling.** The model can only call a fixed set of tools (open a demo, pick or build an exercise, ask a check question, show steps, propose an interview, recommend next steps, remember a profile fact). Unknown tools and invalid input are rejected; the model cannot interrupt a timed interview. A small deterministic router chooses the model, the few tools exposed per turn and the token budget without an extra model call.
- **Deterministic SQL evaluation.** Every question has a reference answer and several datasets (sample, NULLs, ties, duplicates, boundaries). Your query is run on all of them and compared by results (row order only where the question requires it). The AI explains the checker's evidence and never overrules it.
- **Question bank.** 294 hand-authored questions (about 77 easy, 141 medium, 76 hard). Each reference and an independently written alternative are executed on every dataset, and known wrong answers must be rejected. About 130 are reserved for interviews.
- **Verified generation patterns.** 15 reusable patterns (top-N per group, correlated subqueries, anti-joins, running totals, month-over-month, ranking with ties, longest streak, median, …) across 6 scenarios. Each generated instance is checked the same way before you see it. Free-form AI-written questions also exist but are labelled **experimental** and are not graded in interviews; they are unreliable and the app falls back to verified patterns.
- **Independent practice.** "Give me 10 medium JOIN questions" is parsed locally: questions are queued, run, graded and advanced with no model calls. AI is used only when you ask for help or explanation.
- **Mock interviews.** The AI proposes, you confirm. Questions are chosen before the timer starts; no hints, no solutions, no model calls while the timer runs. Scoring is deterministic. Predefined multiple-choice follow-ups are scored separately; your free-text reasoning is reviewed qualitatively afterwards and never changes a score.
- **Persistent memory.** Attempts and session summaries are stored per anonymous user in Convex. The companion only mentions history that exists in those records; skipped questions are not counted as wrong answers.
- **Hybrid AI access.** A shared free Groq key with per-user and global request and token caps, or your own free Groq key (kept in the browser tab's session storage only, sent per request in a header, never stored server-side). If AI is unavailable, SQL practice, demos and verified questions keep working.

## Stack
Next.js 16 (webpack) · React 19 · TypeScript (strict) · Tailwind 4 · CodeMirror 6 · `@sqlite.org/sqlite-wasm` · Vercel AI SDK 7 + `@ai-sdk/groq` (gpt-oss models) · Zod 4 · Convex + `@convex-dev/auth` · Vitest · Playwright.

## Setup
```bash
npm install
cp .env.example .env.local            # add GROQ_API_KEY
npx convex dev                         # creates a dev deployment, writes NEXT_PUBLIC_CONVEX_URL, pushes /convex
node scripts/generate-auth-keys.mjs    # prints JWT_PRIVATE_KEY and JWKS
npx convex env set JWT_PRIVATE_KEY -- "<value>"   # likewise JWKS, and SITE_URL http://localhost:3000
npm run dev                            # http://localhost:3000
```
Without `NEXT_PUBLIC_CONVEX_URL` the app still runs in practice-only mode (no AI, no memory).

Commands: `npm run dev` · `npm run build` · `npm run typecheck` · `npm test` · `npx playwright test` (needs a build; the browser tests mock the AI) · `npm run content:build` (re-verifies the authored questions).

## Deployment (Vercel Hobby + Convex free plan)
1. `npx convex deploy`; on the production deployment set `JWT_PRIVATE_KEY`, `JWKS` and `SITE_URL` (your Vercel URL).
2. In Vercel set `GROQ_API_KEY`, optionally `GROQ_MODEL` / `GROQ_FAST_MODEL`, and `NEXT_PUBLIC_CONVEX_URL` (production). Add `CONVEX_DEPLOY_KEY` only if Vercel runs the Convex deploy.
3. Production builds send a strict CSP and other security headers (`next.config.ts`). Leave `AI_DEBUG` unset: it is an opt-in, key-scrubbed development log.

## Privacy and limits
- Your messages, SQL and a short summary of your learning history are sent to Groq to generate replies. SQL runs in your browser.
- History lives in Convex under an anonymous account tied to the browser. **Clearing site data loses it; there is no cross-device recovery.** "Delete my learning history" is in Settings. No analytics or ads.
- The shared Groq free tier is small and has daily token limits; when it is used up the app says so and offers practice without AI. Anonymous sign-up is limited by quotas, not CAPTCHA.
- Practice feedback is not a prediction of any real interview.
- Voice input and read-aloud, if used, rely on your browser's speech service.

## Licences
SQLMentor AI is released under the MIT License (see `LICENSE`). Third-party components keep their own licences: see `THIRD_PARTY_NOTICES.md` and `licences/`.
