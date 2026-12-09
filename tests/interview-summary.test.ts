import { describe, expect, it } from 'vitest';
import { interviewSummary, type Report } from '../src/lib/interview';

describe('interviewSummary (fallback when AI review is unavailable)', () => {
  it('states only the app-computed score', () => {
    const r = { score: 3, total: 5, timedOut: false, weak: ['nulls'], strong: ['inner'], items: [] } as unknown as Report;
    const t = interviewSummary(r);
    expect(t).toContain('3 of 5');
    expect(t).not.toMatch(/great|excellent/i);
  });
});
