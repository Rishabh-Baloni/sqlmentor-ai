/**
 * Tiny Markdown subset for companion messages. Pure functions that return plain data; the React layer renders
 * these as text nodes, so model output can never become HTML or script. Streaming-safe: an unterminated
 * ``` fence or ** marker simply renders as it stands and fixes itself when the rest arrives.
 */
export type Block =
  | { t: 'p'; text: string }
  | { t: 'h'; text: string }
  | { t: 'ul' | 'ol'; items: string[] }
  | { t: 'code'; lang: string; code: string; open: boolean }
  | { t: 'table'; head: string[]; rows: string[][] }
  | { t: 'quote'; text: string };

const cells = (l: string) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const isSep = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes('-');
const isRow = (l: string) => l.includes('|') && l.trim().length > 1;

export function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s*```\s*([a-zA-Z0-9_-]*)\s*$/.exec(line);
    if (fence) {
      const code: string[] = []; i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
      const closed = i < lines.length; i++;
      out.push({ t: 'code', lang: fence[1].toLowerCase(), code: code.join('\n'), open: !closed });
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const h = /^\s{0,3}#{1,4}\s+(.*)$/.exec(line);
    if (h) { out.push({ t: 'h', text: h[1].trim() }); i++; continue; }
    if (isRow(line) && i + 1 < lines.length && isSep(lines[i + 1])) {
      const head = cells(line); const rows: string[][] = []; i += 2;
      while (i < lines.length && isRow(lines[i]) && !isSep(lines[i])) rows.push(cells(lines[i++]));
      out.push({ t: 'table', head, rows });
      continue;
    }
    const ul = /^\s*[-*•]\s+/.test(line); const ol = /^\s*\d{1,2}[.)]\s+/.test(line);
    if (ul || ol) {
      const re = ul ? /^\s*[-*•]\s+(.*)$/ : /^\s*\d{1,2}[.)]\s+(.*)$/;
      const items: string[] = [];
      while (i < lines.length) {
        const m = re.exec(lines[i]);
        if (m) { items.push(m[1]); i++; }
        else if (lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && items.length) { items[items.length - 1] += ' ' + lines[i].trim(); i++; }
        else break;
      }
      out.push({ t: ul ? 'ul' : 'ol', items });
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push({ t: 'quote', text: q.join(' ') });
      continue;
    }
    const p: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*```/.test(lines[i]) && !/^\s{0,3}#{1,4}\s/.test(lines[i]) && !/^\s*([-*•]|\d{1,2}[.)])\s+/.test(lines[i]) && !/^\s*>/.test(lines[i])) p.push(lines[i++].trim());
    out.push({ t: 'p', text: p.join(' ') });
  }
  return out;
}

export type Inline = { t: 'text' | 'b' | 'i' | 'code'; s: string };

/** `code`, **bold**, *italic*. Links and HTML are NOT interpreted: they stay literal text. */
export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  const re = /`([^`\n]+)`|\*\*([^*\n]+?)\*\*|(?<![*\w])\*([^*\n]+?)\*(?![*\w])/g;
  let last = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m.index > last) out.push({ t: 'text', s: src.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: 'code', s: m[1] });
    else if (m[2] !== undefined) out.push({ t: 'b', s: m[2] });
    else out.push({ t: 'i', s: m[3] });
    last = re.lastIndex;
  }
  if (last < src.length) out.push({ t: 'text', s: src.slice(last) });
  return out;
}

const KW = new Set(('select from where group by having order limit offset join inner left right full outer cross on using as and or not in is null like between exists distinct union all case when then else end with over partition rows range unbounded preceding following current row asc desc insert into values update set delete create table cast coalesce count sum avg min max row_number rank dense_rank lag lead ntile first_value last_value true false primary key integer text real').split(' '));
export type Tok = { k: 'kw' | 'str' | 'num' | 'com' | 'txt'; s: string };

export function highlightSql(code: string): Tok[] {
  const out: Tok[] = [];
  const re = /(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^']|'')*'?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)/g;
  let last = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    if (m.index > last) out.push({ k: 'txt', s: code.slice(last, m.index) });
    if (m[1]) out.push({ k: 'com', s: m[1] });
    else if (m[2]) out.push({ k: 'str', s: m[2] });
    else if (m[3]) out.push({ k: 'num', s: m[3] });
    else out.push({ k: KW.has(m[4].toLowerCase()) ? 'kw' : 'txt', s: m[4] });
    last = re.lastIndex;
  }
  if (last < code.length) out.push({ k: 'txt', s: code.slice(last) });
  return out;
}

/** Plain text for read-aloud: no fences, markers or table pipes. */
export function plainText(src: string): string {
  return parseBlocks(src).map((b) => {
    if (b.t === 'code') return 'There is a code example on screen.';
    if (b.t === 'table') return 'A small table is on screen.';
    if ('items' in b) return b.items.map((x) => parseInline(x).map((i) => i.s).join('')).join('. ');
    return parseInline(b.text).map((i) => i.s).join('');
  }).join(' ');
}

/** Models sometimes type a tool name as speech ("recommend_next: [...]"). Tools are invisible plumbing: drop those fragments. */
export function stripToolLeaks(text: string): string {
  return text
    .replace(/\*{0,2}\b(?:recommend_next|select_exercise|pattern_exercise|open_demo|ask_question|show_steps|propose_interview|generate_exercise|remember_profile)\b\*{0,2}\s*[:(=][^\n]*/g, '')
    // a bare tool name at the start of a line ("select_exercise aggnulls") is a leaked call, not prose
    .replace(/^[ \t]*(?:recommend_next|select_exercise|pattern_exercise|open_demo|ask_question|show_steps|propose_interview|generate_exercise|remember_profile)\b[^\n]*$/gm, '')
    .replace(/\n{3,}/g, '\n\n').trim();
}
