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

test('assignment period: edit, order error, undo at 390 px (#581)', async ({ page }) => {
  await page.goto('/');
  await openWorkspaceFile(page, demandWorkspace());
  await pickUnit(page, 'Team Delta');
  await openTeamView(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const card = page.locator('[data-demand-card]');
  const jordan = card.locator('[data-demand="d1"] [data-who="person-jordan"]');
  await expect(jordan.locator('[data-who-period]')).toHaveCount(0);

  await jordan.getByRole('button', { name: 'Edit the assignment of Jordan' }).click();
  const dialog = page.getByRole('dialog', { name: 'Assignment of Jordan' });
  await dialog.getByLabel('From').fill('2027-06-30');
  await dialog.getByLabel('To').fill('2027-03-01');
  await expect(dialog.getByRole('alert')).toContainText('The end (To) is before the start');
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();

  await dialog.getByLabel('To').fill('2027-09-30');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(jordan.locator('[data-who-period]')).toHaveText('06/30/2027–09/30/2027');
  const undo = page.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await undo.click();
  await expect(jordan.locator('[data-who-period]')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Change undone.' })).toBeVisible();
});

test('assignment: change FTE, remove with confirmation, undo (#601)', async ({ page }) => {
  await page.goto('/');
  await openWorkspaceFile(page, demandWorkspace());
  await pickUnit(page, 'Team Delta');
  await openTeamView(page);
  const card = page.locator('[data-demand-card]');
  const jordan = card.locator('[data-demand="d1"] [data-who="person-jordan"]');

  await jordan.getByRole('button', { name: 'Edit the assignment of Jordan' }).click();
  const dialog = page.getByRole('dialog', { name: 'Assignment of Jordan' });
  const fte = dialog.getByLabel('FTE');
  await fte.fill('0');
  await fte.blur();
  await expect(dialog.getByRole('alert')).toContainText('Please at least 0.1');
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await fte.fill('0.2');
  await fte.blur();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(jordan).toContainText('0.2');
  await expect(
    page.getByRole('status').filter({ hasText: 'Assignment of Jordan changed: 0.2 FTE' }),
  ).toBeVisible();

  await jordan.getByRole('button', { name: 'Edit the assignment of Jordan' }).click();
  await dialog.getByRole('button', { name: 'Remove' }).click();
  const confirm = page.getByRole('dialog', { name: 'Remove Jordan from the demand?' });
  await confirm.getByRole('button', { name: 'Remove' }).click();
  await expect(jordan).toHaveCount(0);
  await expect(
    page.getByRole('status').filter({ hasText: 'Jordan removed from the demand.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(jordan).toBeVisible();
});
