import { describe, expect, it } from 'vitest';
import { stripToolLeaks, highlightSql, parseBlocks, parseInline, plainText } from '../src/lib/markdown';

describe('markdown subset', () => {
  it('parses paragraphs, headings, lists, tables and fenced SQL', () => {
    const b = parseBlocks('## Why\nA **LEFT JOIN** keeps `employees`.\n\n- one\n- two\n\n1. first\n2. second\n\n| a | b |\n|---|---|\n| 1 | NULL |\n\n```sql\nSELECT 1;\n```');
    expect(b.map((x) => x.t)).toEqual(['h', 'p', 'ul', 'ol', 'table', 'code']);
    expect(b[4]).toMatchObject({ head: ['a', 'b'], rows: [['1', 'NULL']] });
    expect(b[5]).toMatchObject({ lang: 'sql', code: 'SELECT 1;', open: false });
  });
  it('handles streaming: an unclosed fence is an open code block, not an error', () => {
    const b = parseBlocks('Try:\n```sql\nSELECT name\nFROM emp');
    expect(b[1]).toMatchObject({ t: 'code', open: true, code: 'SELECT name\nFROM emp' });
  });
  it('unterminated markers stay literal while streaming', () => {
    expect(parseInline('this is **bold')).toEqual([{ t: 'text', s: 'this is **bold' }]);
    expect(parseInline('a **b** `c` *d*').map((x) => x.t)).toEqual(['text', 'b', 'text', 'code', 'text', 'i']);
  });
  it('never interprets HTML or links: they remain inert literal text', () => {
    const evil = '<img src=x onerror=alert(1)> [click](javascript:alert(1)) <script>x</script>';
    const inl = parseInline(evil);
    expect(inl).toEqual([{ t: 'text', s: evil }]);
    const blocks = parseBlocks(evil);
    expect(blocks).toEqual([{ t: 'p', text: evil }]); // rendered by React as a text node, so it is displayed, not executed
  });
  it('snake_case identifiers are not italicised', () => expect(parseInline('use dept_id and order_id here')).toEqual([{ t: 'text', s: 'use dept_id and order_id here' }]));
  it('highlights SQL keywords, strings, numbers and comments', () => {
    const t = highlightSql("SELECT name FROM t WHERE x = 'a' AND y > 10 -- note");
    const kinds = Object.fromEntries(t.map((x) => [x.s.trim(), x.k]));
    expect(kinds.SELECT).toBe('kw'); expect(kinds["'a'"]).toBe('str'); expect(kinds['10']).toBe('num'); expect(kinds['-- note']).toBe('com'); expect(kinds.name).toBe('txt');
    expect(t.map((x) => x.s).join('')).toBe("SELECT name FROM t WHERE x = 'a' AND y > 10 -- note"); // lossless
  });
  it('read-aloud text drops markup', () => expect(plainText('**Hi** `x`\n```sql\nSELECT 1\n```')).not.toMatch(/[*`]/));
  it('drops tool names a model typed as speech, keeps normal text', () => {
    expect(stripToolLeaks('Try this.\n**recommend_next**: ["a","b"]')).toBe('Try this.');
    expect(stripToolLeaks('Use the open_demo idea of joins')).toBe('Use the open_demo idea of joins');
  });
});

describe('stripToolLeaks (bare tool lines)', () => {
  it('removes a leaked bare tool call line but keeps prose', async () => {
    const { stripToolLeaks } = await import('../src/lib/markdown');
    expect(stripToolLeaks('Last time you struggled with NULLs.\n\nselect_exercise aggnulls')).toBe('Last time you struggled with NULLs.');
    expect(stripToolLeaks('Use select_exercise sparingly.')).toBe('Use select_exercise sparingly.');
  });
});
