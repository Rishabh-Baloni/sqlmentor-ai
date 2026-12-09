/**
 * Compact what we resend: tool payloads of OLD messages, reasoning and step markers are dropped (the current screen and
 * learning events already carry the facts). Notes like "[tool]" are avoided: models imitate them as fake speech.
 */
type Part = { type: string; [k: string]: unknown };
type Msg = { role: string; parts?: Part[]; [k: string]: unknown };

export function compactHistory(messages: Msg[], keep: number): Msg[] {
  const tail = messages.slice(-keep);
  const out = tail.map((m, i) => {
    if (i === tail.length - 1 || !m.parts) return m; // the live message keeps real tool parts (continuations need them)
    const parts: Part[] = [];
    for (const p of m.parts) {
      if (p.type === 'step-start' || p.type === 'reasoning') continue;
      if (p.type.startsWith('tool-') || p.type === 'dynamic-tool') continue;
      parts.push(p);
    }
    return { ...m, parts };
  });
  return out.filter((m) => !m.parts || m.parts.length > 0);
}

export function lastUserText(messages: Msg[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== 'user') continue;
    return (m.parts ?? []).filter((p) => p.type === 'text').map((p) => String(p.text ?? '')).join(' ');
  }
  return '';
}
