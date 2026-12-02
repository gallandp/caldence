import { expect, test, type Page } from '@playwright/test';
import { staffingWorkspace } from './line-fixture';
import { openWorkspaceFile, showView, useFileFallback } from './helpers';

test.use({ locale: 'en-US' });
test.beforeEach(async ({ page }) => {
  await useFileFallback(page);
  await page.goto('/');
});

async function toSkills(page: Page) {
  await openWorkspaceFile(page, staffingWorkspace(), 'line.caldence.json');
  const world = page
    .getByRole('radiogroup', { name: 'World' })
    .getByRole('radio', { name: 'Line' });
  await world.click();
  await showView(page, 'Skills');
  return page.getByRole('tabpanel', { name: 'Skills' });
}

const row = (view: ReturnType<Page['getByRole']>, skill: string) =>
  view.locator('li').filter({ has: view.page().getByLabel(`Name of ${skill}`, { exact: true }) });

test('the skills page counts, filters, bulk-assigns and merges (#592)', async ({ page }) => {
  const view = await toSkills(page);
  // Lager: Alex and Sam hold it, Alpha and Gamma ask for 1.5 FTE.
  await expect(row(view, 'Orvalis Lager')).toContainText('2 people · needed 1.5 FTE');
  await expect(row(view, 'Orvalis Lager')).not.toContainText('Short by');

  // Search narrows the catalog.
  await view.getByLabel('Search skill or family').fill('handel');
  await expect(view.getByLabel('Name of Orvalis Lager', { exact: true })).toHaveCount(0);
  await expect(view.getByLabel('Name of Orvalis Handel', { exact: true })).toBeVisible();
  await view.getByLabel('Search skill or family').fill('');

  // Take Lager from everyone at once: it is now short.
  await view.getByRole('button', { name: 'People with Orvalis Lager' }).click();
  const holders = page.getByRole('dialog', { name: 'People with Orvalis Lager' });
  await holders.getByRole('button', { name: 'Untick all shown' }).click();
  await holders.getByRole('button', { name: 'Save' }).click();
  await expect(row(view, 'Orvalis Lager')).toContainText('0 people');
  await expect(row(view, 'Orvalis Lager')).toContainText('Short by 1.5 FTE');

  // Give it to two people at once; the staff page shows it too.
  await view.getByRole('button', { name: 'People with Orvalis Lager' }).click();
  await holders.getByLabel('Search person').fill('o');
  await holders.getByLabel('Mo', { exact: true }).check();
  await holders.getByLabel('Ola', { exact: true }).check();
  await holders.getByRole('button', { name: 'Save' }).click();
  await expect(row(view, 'Orvalis Lager')).toContainText('2 people');
  await showView(page, 'Staff');
  const staff = page.getByRole('tabpanel', { name: 'Staff' });
  await expect(staff.locator('tbody tr').filter({ hasText: 'Ola' })).toContainText('Orvalis Lager');

  // Merge Handel into Lager after a confirmation that names what moves.
  await showView(page, 'Skills');
  await view.getByLabel('Merge skill').selectOption({ label: 'Orvalis Handel' });
  await view.getByLabel('Into', { exact: true }).selectOption({ label: 'Orvalis Lager' });
  await view.getByRole('button', { name: 'Merge', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Merge Orvalis Handel into Orvalis Lager?' });
  await expect(confirm).toContainText('2 people · 1 demand');
  await confirm.getByRole('button', { name: 'Merge' }).click();
  await expect(view.getByLabel('Name of Orvalis Handel', { exact: true })).toHaveCount(0);
  // Mo held both; Sam comes with Handel: Mo, Ola, Sam.
  await expect(row(view, 'Orvalis Lager')).toContainText('3 people · needed 2.5 FTE');
});

test('experience levels: define, assign in bulk, show the spread, delete (#593)', async ({
  page,
}) => {
  const view = await toSkills(page);
  for (const name of ['Lead', 'Trainee']) {
    await view.getByLabel('New level').fill(name);
    await view.getByRole('button', { name: 'Add level' }).click();
  }
  // Trainee is the lower one: move it up.
  await view.getByRole('button', { name: 'Move Trainee up' }).click();
  await expect(view.getByLabel('Name of level Trainee')).toBeVisible();
  await expect(view.getByRole('button', { name: 'Move Trainee up' })).toBeDisabled();

  // Everyone holding Lager becomes Lead at once; then one of them a Trainee.
  await view.getByRole('button', { name: 'People with Orvalis Lager' }).click();
  const holders = page.getByRole('dialog', { name: 'People with Orvalis Lager' });
  await holders.getByLabel('Level for all ticked').selectOption({ label: 'Lead' });
  await holders.getByLabel('Level of Sam').selectOption({ label: 'Trainee' });
  await holders.getByRole('button', { name: 'Save' }).click();
  await expect(row(view, 'Orvalis Lager')).toContainText('1 × Trainee, 1 × Lead');

  // Deleting a level in use names how many assignments lose it.
  await view.getByRole('button', { name: 'Delete level Lead' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete level “Lead”?' });
  await expect(confirm).toContainText('1 skill assignment loses this level');
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(row(view, 'Orvalis Lager')).toContainText('1 × Trainee');
  await expect(row(view, 'Orvalis Lager')).not.toContainText('Lead');
});
