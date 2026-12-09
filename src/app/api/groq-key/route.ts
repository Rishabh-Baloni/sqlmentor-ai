import { convexAuthNextjsToken } from '@convex-dev/auth/nextjs/server';
import { KEY_FORMAT, KEY_HEADER } from '@/ai/keys';

export const runtime = 'nodejs';

/**
 * Validates a learner's own Groq key by listing models (no tokens are spent). The key arrives in a header,
 * is used once, and is never stored, logged or echoed. Requires a verified session so this is not an open proxy.
 */
export async function POST(req: Request) {
  if (!(await convexAuthNextjsToken())) return Response.json({ ok: false, message: 'Sign-in is not ready yet. Reload the page.' }, { status: 401 });
  const key = req.headers.get(KEY_HEADER)?.trim();
  if (!key || !KEY_FORMAT.test(key)) return Response.json({ ok: false, message: 'That does not look like a Groq API key (it starts with gsk_).' }, { status: 400 });
  try {
    const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
    if (r.ok) return Response.json({ ok: true });
    if (r.status === 401 || r.status === 403) return Response.json({ ok: false, message: 'Groq rejected this key.' }, { status: 200 });
    return Response.json({ ok: false, message: `Groq could not check the key right now (status ${r.status}).` }, { status: 200 });
  } catch {
    return Response.json({ ok: false, message: 'Could not reach Groq to check the key.' }, { status: 200 });
  }
}
