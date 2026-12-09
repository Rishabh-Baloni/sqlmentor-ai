import { expect, test } from '@playwright/test';
import { BANK } from '../../src/content/bank';
import { mockChat, stream, text, tool } from './helpers';

test('teach → demo → predict → challenge → wrong → explained → correct (MOCKED AI, real SQL engine)', async ({ page }) => {
  const mock = await mockChat(page, [
    () => stream(text('Let me show you.'), tool('open_demo', { demoId: 'joins', variantId: 'left' })),
    () => stream(text('Right. Now try this one.')),                       // continuation after the tool result
    () => stream(text('Nice prediction. Practise:'), tool('select_exercise', { concepts: ['left join', 'outer'], reason: 'Keeps unmatched rows.' })),
    () => stream(text('Same.')),
    (b) => stream(text(`I see the checker says ${(b.appState as { evaluation?: { verdict: string } }).evaluation?.verdict}.`)),
  ]);

  await page.goto('/');
  await page.getByLabel('What do you want to work on?').fill('Teach me LEFT JOIN');
  await page.getByRole('button', { name: 'Start' }).click();

  // The model's tool call opened a trusted demo; SQLite computed the result in the browser.
  await expect(page.getByRole('heading', { name: 'INNER JOIN vs LEFT JOIN' })).toBeVisible();
  const result = page.getByRole('region', { name: 'Demo result' });
  await expect(result.locator('tbody tr')).toHaveCount(5);           // LEFT JOIN keeps all 5 employees
  await page.getByRole('tab', { name: 'INNER JOIN' }).click();
  await expect(result.locator('tbody tr')).toHaveCount(3);           // INNER removes Dot and Eli
  // Edit the data: switch off Ada and the result shrinks.
  await page.getByLabel('Include employees row 1').uncheck();
  await expect(result.locator('tbody tr')).toHaveCount(2);

  // Predict → a deterministic event goes to the (mock) AI, which then selects an exercise.
  await page.getByRole('button', { name: '5', exact: true }).click();
  await expect(page.getByText('Right.').first()).toBeVisible();
  await expect(page.locator('h2').filter({ hasNotText: 'INNER JOIN' }).first()).toBeVisible({ timeout: 15_000 });
  const title = await page.locator('h2').first().innerText();
  const ex = BANK.find((e) => e.title === title)!;
  expect(ex, `bank has "${title}"`).toBeTruthy();
  expect(ex.role).not.toBe('interview');

  // A wrong query is graded by the deterministic checker, and the AI only gets that verdict.
  const editor = page.getByLabel('SQL query');
  await editor.click();
  await page.keyboard.type(`SELECT 1 AS nope`);
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('Checker ·')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Not yet|Syntax error|Query error/)).toBeVisible();
  await expect.poll(() => mock.bodies.length).toBeGreaterThanOrEqual(5);
  const last = mock.bodies.at(-1)!;
  const ev = (last.appState as { evaluation: { verdict: string; feedback: string[] } }).evaluation;
  expect(ev.verdict).not.toBe('accepted');
  expect(JSON.stringify(last)).not.toContain(ex.reference);            // the reference never leaves the browser
  expect((last.messages as unknown[]).length).toBeLessThanOrEqual(14);
  await expect(page.getByText(/I see the checker says/)).toBeVisible();

  // The reference solution is accepted by results, whatever its text.
  await editor.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(ex.reference);
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('Correct', { exact: true })).toBeVisible({ timeout: 15_000 });
});

test('invalid or unknown model tool calls are rejected and nothing renders', async ({ page }) => {
  await mockChat(page, [
    () => stream(text('Opening.'), tool('open_demo', { demoId: 'does-not-exist' })),
    () => stream(text('Trying another.'), tool('rm_rf', { path: '/' })),
  ]);
  await page.goto('/');
  await page.getByLabel('What do you want to work on?').fill('hi');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText('Could not run “Opened an interactive demo”')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('region', { name: 'Demo result' })).toHaveCount(0);
});

test('AI quota exhausted: clear message and the SQL workspace still works', async ({ page }) => {
  await page.route('**/api/chat', (r) => r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ code: 'user_quota', message: "You have used today's AI messages." }) }));
  await page.goto('/');
  await page.getByLabel('What do you want to work on?').fill('Teach me LEFT JOIN');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText(/used today/)).toBeVisible();
  await page.getByRole('button', { name: 'Practise a question' }).click();
  await expect(page.getByLabel('SQL query')).toBeVisible();
  await page.getByLabel('SQL query').click();
  await page.keyboard.type('SELECT 1 AS x');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Query output' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Small hint' }).click();
  await expect(page.getByText(/^Hint: |no built-in hints/)).toBeVisible();
});
