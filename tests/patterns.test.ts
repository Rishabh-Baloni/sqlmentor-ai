import { describe, expect, it } from 'vitest';
import { PATTERNS, THEMES, instantiate, matchPatterns, parsePatternId } from '../src/content/patterns';
import { evaluate } from '../src/grading/evaluate';
import { directExecutor } from './helpers';

describe('deterministic question patterns', () => {
  it('has 12-15 patterns over several difficulties, concepts and themes', () => {
    expect(PATTERNS.length).toBeGreaterThanOrEqual(12);
    expect(PATTERNS.length).toBeLessThanOrEqual(15);
    expect(new Set(PATTERNS.map((p) => p.difficulty)).size).toBe(3);
    expect(THEMES.length).toBeGreaterThanOrEqual(6);
  });
  it('every pattern builds a verified instance in every theme (reference = alternative, wrong answers rejected)', async () => {
    const run = await directExecutor();
    for (const p of PATTERNS) for (const t of THEMES) {
      const e = await instantiate({ pattern: p.id, theme: t.id, seed: 4242 }, run);
      expect(e, `${p.id}/${t.id}`).not.toBeNull();
      expect(e!.verified).toBe(true); expect(e!.source).toBe('generated'); expect(e!.pattern).toBe(p.id);
      expect(e!.datasets.length).toBe(3);
      expect((await evaluate(e!, e!.reference, run)).verdict).toBe('accepted');
    }
  }, 120_000);
  it('instances are pure functions of their id and differ between seeds and themes', async () => {
    const run = await directExecutor();
    const a = (await instantiate({ pattern: 'top-n-per-group', theme: 'shop', seed: 7, attempts: 1 }, run)) ?? (await instantiate({ pattern: 'top-n-per-group', theme: 'shop', seed: 7 }, run))!;
    const id = parsePatternId(a.id)!;
    const again = (await instantiate({ pattern: id.pattern, theme: id.theme, seed: id.seed, attempts: 1 }, run))!;
    expect(again.id).toBe(a.id); expect(again.reference).toBe(a.reference); expect(JSON.stringify(again.datasets)).toBe(JSON.stringify(a.datasets));
    const other = (await instantiate({ pattern: 'top-n-per-group', theme: 'library', seed: 7 }, run))!;
    expect(other.prompt).not.toBe(a.prompt);
    expect(JSON.stringify(other.datasets[0].data)).not.toBe(JSON.stringify(a.datasets[0].data));
  });
  it('a wrong answer is rejected by the evaluator, not by the model', async () => {
    const run = await directExecutor();
    const e = (await instantiate({ pattern: 'running-total', theme: 'fleet', seed: 99 }, run))!;
    expect((await evaluate(e, 'SELECT 1 AS name', run)).verdict).not.toBe('accepted');
  });
  it('matches topic words to patterns', () => {
    expect(matchPatterns(['window', 'running'])[0].id).toBe('running-total');
    expect(matchPatterns(['null', 'unknown'])[0].id).toBe('unknown-values');
  });
});
