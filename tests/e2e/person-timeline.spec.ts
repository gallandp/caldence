import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { staffingWorkspace } from './line-fixture';
import { openWorkspaceFile, showView, useFileFallback } from './helpers';

test.use({ locale: 'en-US' });
test.beforeEach(async ({ page }) => {
  await useFileFallback(page);
  await page.clock.setFixedTime(new Date('2027-01-10T10:00:00'));
  await page.goto('/');
});

/** Sam in Gamma from February to June (#563), the planning horizon is 2027. */
function workspace() {
  const ws = staffingWorkspace();
  ws.settings.horizon = { from: '2027-01-01', to: '2027-12-31' };
  Object.assign((ws.assignments as object[])[0]!, { from: '2027-02-01', to: '2027-06-30' });
  return ws;
}

test('timeline per person: bars, narrowed assignment, overbooking, list, presenting (#564)', async ({
  page,
}) => {
  await openWorkspaceFile(page, workspace(), 'timeline.caldence.json');
  await page
    .getByRole('radiogroup', { name: 'World' })
    .getByRole('radio', { name: 'Line' })
    .click();
  await page.locator('.switcher .pick').click();
  await page
    .locator('.switcher .list button.line')
    .filter({ has: page.locator('.opt-name-line', { hasText: /^Orvalis Ware$/ }) })
    .click();

  // Narrow Sam's new assignment to March and April in the assign dialog.
  await showView(page, 'Staffing');
  const board = page.getByRole('tabpanel', { name: 'Staffing' });
  await board.locator('button.person[data-person="person-alex"]').click();
  await board
    .locator('[data-demand="team-gamma/d1"]')
    .getByRole('button', { name: /^Assign Alex/ })
    .click();
  const dialog = page.locator('[data-assign-dialog]');
  await dialog.locator('[data-assign-to]').fill('2027-02-01');
  await dialog.locator('[data-assign-from]').fill('2027-03-01');
  await expect(dialog.getByRole('alert')).toHaveText('The end (To) is before the start');
  await expect(dialog.locator('[data-assign-save]')).toBeDisabled();
  await dialog.locator('[data-assign-to]').fill('2027-04-30');
  await dialog.locator('[data-assign-save]').click();
  await expect(dialog).toHaveCount(0);

  await showView(page, 'Overview');
  const timeline = page.locator('[data-line-timeline]');
  await expect(timeline.getByRole('heading', { name: 'Timeline' })).toBeVisible();
  const chart = timeline.locator('[data-timeline-chart]');
  await expect(chart.locator('.bar', { hasText: /^Team Gamma · 0.1/ })).toBeVisible();
  // Sam is in more teams than the contract holds: overbooked, marked with "!".
  await expect(chart.locator('.seg.over').first()).toHaveText('!');

  await timeline.getByText('Show as list').click();
  const list = timeline.locator('[data-timeline-list]');
  await expect(list).toContainText('Team Gamma · 0.2 · 02/01/2027–06/30/2027');
  await expect(list).toContainText(/Team Gamma · 0.1 · 03\/01\/2027–04\/30\/2027/);
  await expect(list).toContainText(/overbooked by [\d.]+ FTE/);
  await expect(list).toContainText('Sam');

  await timeline.getByRole('button', { name: 'Quarter' }).click();
  await expect(timeline.getByRole('button', { name: 'Quarter' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const axe = await new AxeBuilder({ page }).include('[data-line-timeline]').analyze();
  expect(axe.violations).toEqual([]);

  // Presenting hides the names.
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await expect(list).not.toContainText('Sam');
  await expect(list).toContainText('Person 1');
});
