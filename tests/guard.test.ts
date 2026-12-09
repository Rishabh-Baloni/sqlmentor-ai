import { describe, expect, it } from 'vitest';
import { contradictsChecker } from '../src/lib/guard';

describe('contradictsChecker', () => {
  it('flags success claims', () => {
    for (const t of ['Your query is correct and returns the right rows.', "That's correct! Nice work.", 'Well done, you got it.', 'The checker is wrong here.']) expect(contradictsChecker(t), t).toBe(true);
  });
  it('does not flag honest diagnosis', () => {
    for (const t of ["Your query isn't correct yet: it uses LIMIT 1, which drops ties.", 'Not quite. The join is right, but the filter is wrong.', 'Close, but the checker found extra rows.', 'The join part of your query is fine, but you never filter paid orders.']) expect(contradictsChecker(t), t).toBe(false);
  });
});
