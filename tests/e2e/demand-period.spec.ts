import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { openTeamView, openWorkspaceFile, pickUnit, useFileFallback } from './helpers';
import { demandWorkspace } from './demand-fixture';

test.use({ locale: 'en-US' });
test.beforeEach(async ({ page }) => {
  await useFileFallback(page);
  await page.clock.setFixedTime(new Date('2027-01-10T10:00:00'));
});

test('demand period: create, validate, edit, ended, file without dates (#563)', async ({
  page,
}) => {
  await page.goto('/');
  await openWorkspaceFile(page, demandWorkspace());
  await pickUnit(page, 'Team Delta');
  await openTeamView(page);
  const card = page.locator('[data-demand-card]');
  const rows = card.getByRole('list', { name: 'Demand of Team Delta' });
  const add = card.locator('form.add-row');

  // A file without periods shows none and behaves as before.
  await expect(rows.locator('[data-demand-period]')).toHaveCount(0);
  await expect(card.locator('[data-demand-sum]')).toHaveText('0.7 of 2.0 FTE committed');

  // The end before the start is refused.
  await card.getByLabel('Skill', { exact: true }).selectOption('Ledgerline Ops');
  await add.getByLabel('From').fill('2027-06-30');
  await add.getByLabel('To').fill('2027-03-01');
  await card.getByRole('button', { name: 'Add demand' }).click();
  await expect(card).toContainText('The end (To) is before the start');

  // Create a demand for a phase.
  await add.getByLabel('From').fill('2027-03-01');
  await add.getByLabel('To').fill('2027-06-30');
  await card.getByRole('button', { name: 'Add demand' }).click();
  const row = rows.locator('[data-demand="d3"]');
  await expect(row.locator('[data-demand-period]')).toHaveText('03/01/2027–06/30/2027');
  await expect(add.getByLabel('From')).toHaveValue('');

  // Edit it so that it ends before today: it stays, marked as ended.
  await row.getByRole('button', { name: 'Edit demand Ledgerline Ops' }).click();
  const edit = card.locator('form.edit');
  await edit.getByLabel('From').fill('');
  await edit.getByLabel('To').fill('2027-01-05');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(row.locator('[data-demand-period]')).toHaveText('until 01/05/2027 · ended');
  await expect(row).toHaveAttribute('data-ended', 'true');

  const axe = await new AxeBuilder({ page }).include('[data-demand-card]').analyze();
  expect(axe.violations).toEqual([]);
});
