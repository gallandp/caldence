import { expect, test, type Page } from '@playwright/test';
import { emptyWorkspace } from '../../src/core/model';
import { openWorkspaceFile, showView, useFileFallback } from './helpers';

// Review findings 1, 3, 14, 16 and 20: a product without meetings and without categories.
test.use({ locale: 'en-US' });
test.beforeEach(async ({ page }) => {
  await useFileFallback(page);
});

const TODAY = '2027-03-17';
const panel = (page: Page) => page.getByRole('tabpanel', { name: /Meetings|Termine/ });

/** One team "Orbit" without meetings or categories; its sprint started two days before the period. */
function emptyProduct() {
  const ws = emptyWorkspace(TODAY);
  ws.settings.locale = 'en';
  ws.categories = [];
  ws.teams = [
    {
      id: 't1',
      name: 'Orbit',
      cadence: { kind: 'sprint', lengthWeeks: 2, start: '2027-03-15' },
      members: [],
      memberHours: {},
      assumptions: {},
      cycles: [],
      events: [],
    },
  ];
  return ws;
}

async function open(page: Page) {
  await page.goto('/');
  await openWorkspaceFile(page, emptyProduct());
  await showView(page, 'Meetings & cadence');
}

test('an empty product offers templates and an unlocked Add meeting', async ({ page }) => {
  await open(page);
  const empty = panel(page).locator('[data-meet-empty]');
  await expect(empty.getByRole('heading', { name: 'No meetings yet' })).toBeVisible();
  // Nothing on this page was changed yet.
  await expect(panel(page).getByRole('button', { name: 'Undo' })).toBeDisabled();

  await empty.getByRole('button', { name: 'Use Scrum' }).click();
  await expect(panel(page).getByRole('table', { name: 'Meetings of Orbit' })).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'Undo' })).toBeEnabled();
  await panel(page).getByRole('button', { name: 'Undo' }).click();
  await expect(empty).toBeVisible();
});

test('Add meeting works without categories: a default one is created', async ({ page }) => {
  await open(page);
  await panel(page).getByRole('button', { name: 'Add meeting' }).click();
  const form = panel(page).getByRole('region', { name: 'New meeting' });
  await expect(form.getByLabel('Category')).toHaveValue(/.+/);
  await expect(form.getByLabel('Category').locator('option:checked')).toHaveText('General');
});

test('cadence: Cancel takes back changes; a start before the period gets a hint', async ({
  page,
}) => {
  await open(page);
  const card = panel(page).locator('section.cadence');
  await expect(card.locator('[data-cadence-off-start]')).toBeVisible();

  await card.getByRole('button', { name: /Change/ }).click();
  await card.getByLabel('Length (weeks)').fill('3');
  await card.getByLabel('Length (weeks)').press('Tab');
  await expect(card.locator('.summary')).toContainText('3 weeks');
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(card.locator('.summary')).toContainText('2 weeks');
  await expect(card.getByRole('button', { name: 'Cancel' })).toHaveCount(0);

  await card.locator('[data-cadence-off-start] button').click();
  await expect(card.locator('[data-cadence-off-start]')).toHaveCount(0);
});
