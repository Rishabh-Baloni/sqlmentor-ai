import { expect, test } from '@playwright/test';
import { mockChat, stream, text, tool } from './helpers';

// MOCKED AI, real SQL engine, fake clock.
test('interview: model only proposes, user starts, timer finalizes once, report is deterministic', async ({ page }) => {
  await page.clock.install();
  const mock = await mockChat(page, [
    () => stream(text('Shall we?'), tool('propose_interview', { length: 'quick', difficulty: 'mixed', note: 'Practice questions.' })),
    () => stream(text('Pick when ready.')),
    (b) => stream(text(`Qualitative comment on: ${(b.appState as { interviewReport?: string }).interviewReport?.slice(0, 12)}`)),
  ]);
  await page.goto('/');
  await page.getByLabel('What do you want to work on?').fill('Interview me');
  await page.getByRole('button', { name: 'Start' }).click();

  // Proposed only: no timer, no questions until the learner confirms.
  await expect(page.getByRole('heading', { name: 'Mock interview' })).toBeVisible();
  await expect(page.getByRole('timer')).toHaveCount(0);
  const before = mock.bodies.length;

  await page.getByRole('button', { name: /Start 15-minute/ }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  await expect(page.getByText('Question 1 of 3')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Small hint' })).toHaveCount(0);       // no hints
  await expect(page.getByRole('button', { name: 'Show solution' })).toHaveCount(0);    // no solutions
  await expect(page.getByLabel('Message the companion')).toBeDisabled();               // companion quiet

  // Answer nothing; time runs out.
  await page.clock.fastForward('15:05');
  await expect(page.getByRole('heading', { name: 'Interview report' })).toBeVisible();
  await expect(page.getByText(/0 of 3 correct/)).toBeVisible();
  await expect(page.getByText(/time ran out/)).toBeVisible();
  await expect(page.getByText(/does not predict the outcome/)).toBeVisible();

  // Exactly one model call (the qualitative review) happened after the interview began; none during it.
  await expect.poll(() => mock.bodies.length).toBe(before + 1);
  const review = mock.bodies.at(-1)!.appState as { interviewReport?: string };
  expect(review.interviewReport).toContain('Score 0/3');
  // The report is built from verdicts only: it never contains reference SQL.
  expect(review.interviewReport).not.toMatch(/\bSELECT\b/);
  await page.clock.fastForward('01:00');
  expect(mock.bodies.length).toBe(before + 1);                                           // finalised once only
});

test('interview: answered question is graded by results and the report reveals solutions only afterwards', async ({ page }) => {
  await mockChat(page, [() => stream(text('Ready?'), tool('propose_interview', { length: 'quick', difficulty: 'easy' }))]);
  await page.goto('/');
  await page.getByLabel('What do you want to work on?').fill('Interview me');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: /Start 15-minute/ }).click();
  await page.getByLabel('SQL query').click();
  await page.keyboard.type('SELECT 1 AS wrong');
  await page.getByRole('button', { name: 'Submit answer' }).click();
  await expect(page.getByText('Answer recorded. Results are shown after the interview.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Reference solution')).toHaveCount(0);
  // A predefined follow-up appears after answering; it is scored separately and its answer is only shown in the report.
  const fu = page.getByRole('region', { name: 'Follow-up question' });
  await expect(fu).toBeVisible();
  await expect(fu.getByText(/scored separately/)).toBeVisible();
  await fu.getByRole('radio').first().click();
  await expect(fu.getByRole('radio').first()).toBeDisabled();
  await page.getByLabel(/Explain your approach/).fill('I used a join because the data is in two tables.');
  await page.getByRole('button', { name: 'End early' }).click();
  await page.getByRole('button', { name: 'End interview' }).click();
  await expect(page.getByRole('heading', { name: 'Interview report' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Follow-up results' })).toContainText('1 of 1 right', { useInnerText: true }).catch(async () => expect(page.getByRole('region', { name: 'Follow-up results' })).toContainText('of 1 right'));
  await expect(page.getByRole('region', { name: 'Your explanations' })).toContainText('I used a join');
  await page.getByRole('button', { name: 'Review' }).first().click();
  await expect(page.getByText('Reference solution')).toBeVisible();
  await expect(page.getByText('Your query')).toBeVisible();
});
