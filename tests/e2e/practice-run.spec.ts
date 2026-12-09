import { expect, test } from '@playwright/test';
import { BANK } from '../../src/content/bank';
import { mockChat, stream, text } from './helpers';

/** MOCK AI but real engine: proves an independent practice run needs ZERO model calls. */
test('"3 easy filtering questions" is configured, graded and advanced with no AI calls', async ({ page }) => {
  const mock = await mockChat(page, []);
  await page.goto('/');
  await page.getByLabel('What do you want to work on?').fill('Give me 3 easy filtering questions');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText(/Starting 3 easy filtering questions/)).toBeVisible({ timeout: 20_000 });

  for (let i = 1; i <= 3; i++) {
    await expect(page.getByText(`Practice · easy filtering · ${i} of 3`)).toBeVisible({ timeout: 15_000 });
    const title = await page.locator('h2').first().innerText();
    const ex = BANK.find((e) => e.title === title)!;
    expect(ex.difficulty).toBe('easy');
    expect(['interview']).not.toContain(ex.role);
    const editor = page.getByLabel('SQL query');
    await editor.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(ex.reference);
    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(page.getByText('Correct', { exact: true })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: i === 3 ? 'Finish' : 'Next question' }).click();
  }
  await expect(page.getByText('easy filtering: 3 of 3 done')).toBeVisible();
  await expect(page.getByText('Solved on your own: 3')).toBeVisible();
  expect(mock.bodies.length).toBe(0);
});

test('a stuck learner gets a free built-in hint; the AI is only called when they press "Ask AI why"', async ({ page }) => {
  const mock = await mockChat(page, [() => stream(text('Your query returns the wrong columns.'))]);
  await page.goto('/');
  await page.getByLabel('What do you want to work on?').fill('Give me 2 easy aggregation questions');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText(/Practice · easy aggregation · 1 of 2/)).toBeVisible({ timeout: 20_000 });
  const editor = page.getByLabel('SQL query');
  await editor.click();
  await page.keyboard.insertText('SELECT 1 AS nope');
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('Checker ·')).toBeVisible({ timeout: 20_000 });
  expect(mock.bodies.length).toBe(0);                                   // a wrong answer alone costs no AI call
  await page.getByRole('button', { name: 'Small hint' }).first().click();
  await expect(page.getByText(/^Hint: /)).toBeVisible();
  expect(mock.bodies.length).toBe(0);                                   // built-in hint: no AI call
  await page.getByRole('button', { name: 'Ask AI why' }).click();
  await expect(page.getByText('Your query returns the wrong columns.')).toBeVisible({ timeout: 15_000 });
  expect(mock.bodies.length).toBe(1);                                   // exactly one AI call, on request
});

test('mobile layout: the SQL editor is reachable without scrolling and the companion is one tap away', async ({ page }) => {
  await mockChat(page, []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByLabel('What do you want to work on?').fill('Give me 2 easy filtering questions');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText(/Practice · easy filtering · 1 of 2/)).toBeVisible({ timeout: 20_000 });
  const box = await page.getByLabel('SQL query').boundingBox();
  expect(box!.y).toBeLessThan(844 - 120);                                   // editor starts well inside the first screen
  await expect(page.getByText('Question 1 of 2')).toHaveCount(0);           // progress is shown once, not twice
  await page.getByRole('tab', { name: /Companion/ }).click();
  await expect(page.getByText(/Starting 2 easy filtering questions/)).toBeVisible();
  const input = await page.getByLabel('Message the companion').boundingBox();
  expect(input!.y + input!.height).toBeLessThanOrEqual(844);                // input is not pushed off screen
});
