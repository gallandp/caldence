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
  view.locator('li').filter({
    has: view.page().getByRole('button', { name: `People with ${skill}`, exact: true }),
  });
const gone = (view: ReturnType<Page['getByRole']>, skill: string) =>
  view.getByRole('button', { name: `People with ${skill}`, exact: true });

test('the skills page counts, filters, bulk-assigns and merges (#592)', async ({ page }) => {
  const view = await toSkills(page);
  // Lager: Alex and Sam hold it, Alpha and Gamma ask for 1.5 FTE.
  await expect(row(view, 'Orvalis Lager')).toContainText('2 people · needed 1.5 FTE');
  await expect(row(view, 'Orvalis Lager')).not.toContainText('Short by');

  // Search narrows the catalog.
  await view.getByLabel('Search skill or family').fill('handel');
  await expect(gone(view, 'Orvalis Lager')).toHaveCount(0);
  await expect(gone(view, 'Orvalis Handel')).toBeVisible();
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
  await view.getByRole('button', { name: 'Actions for Orvalis Handel' }).click();
  await page.getByRole('menuitem', { name: 'Merge into …' }).click();
  const pick = page.getByRole('dialog', { name: 'Merge Orvalis Handel into …' });
  await pick.getByLabel('Into', { exact: true }).selectOption({ label: 'Orvalis Lager' });
  await pick.getByRole('button', { name: 'Merge', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Merge Orvalis Handel into Orvalis Lager?' });
  await expect(confirm).toContainText('2 people · 1 demand');
  await confirm.getByRole('button', { name: 'Merge' }).click();
  await expect(gone(view, 'Orvalis Handel')).toHaveCount(0);
  // Mo held both; Sam comes with Handel: Mo, Ola, Sam.
  await expect(row(view, 'Orvalis Lager')).toContainText('3 people · needed 2.5 FTE');
});

test('experience levels: define, assign in bulk, show the spread, delete (#593)', async ({
  page,
}) => {
  const view = await toSkills(page);
  await expect(view).toContainText('No experience levels');
  await view.getByRole('button', { name: 'Experience levels' }).click();
  const levels = page.getByRole('dialog', { name: 'Experience levels' });
  for (const name of ['Lead', 'Trainee']) {
    await levels.getByLabel('New level').fill(name);
    await levels.getByRole('button', { name: 'Add level' }).click();
  }
  // Trainee is the lower one: move it up.
  await levels.getByRole('button', { name: 'Move Trainee up' }).click();
  await expect(levels.getByLabel('Name of level Trainee')).toBeVisible();
  await expect(levels.getByRole('button', { name: 'Move Trainee up' })).toBeDisabled();
  await levels.getByRole('button', { name: 'Done' }).click();
  await expect(view).toContainText('Experience levels: Trainee → Lead');

  // Everyone holding Lager becomes Lead at once; then one of them a Trainee.
  await view.getByRole('button', { name: 'People with Orvalis Lager' }).click();
  const holders = page.getByRole('dialog', { name: 'People with Orvalis Lager' });
  await holders.getByLabel('Level for all ticked').selectOption({ label: 'Lead' });
  await holders.getByLabel('Level of Sam').selectOption({ label: 'Trainee' });
  await holders.getByRole('button', { name: 'Save' }).click();
  await expect(row(view, 'Orvalis Lager')).toContainText('1 × Trainee, 1 × Lead');

  // Deleting a level in use names how many assignments lose it.
  await view.getByRole('button', { name: 'Experience levels' }).click();
  await levels.getByRole('button', { name: 'Delete level Lead' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete level “Lead”?' });
  await expect(confirm).toContainText('1 skill assignment loses this level');
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(row(view, 'Orvalis Lager')).toContainText('1 × Trainee');
  await expect(row(view, 'Orvalis Lager')).not.toContainText('Lead');
});

test('names are text; rename, add and delete happen on demand (#598)', async ({ page }) => {
  const view = await toSkills(page);
  await expect(view.getByRole('textbox')).toHaveCount(0);

  await view.getByRole('button', { name: 'Actions for Orvalis Lager' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const name = view.getByLabel('Name of Orvalis Lager', { exact: true });
  await name.fill('Orvalis Depot');
  await name.press('Enter');
  await expect(row(view, 'Orvalis Depot')).toBeVisible();

  // Escape cancels a rename.
  await view.getByRole('button', { name: 'Actions for Orvalis Depot' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await view.getByLabel('Name of Orvalis Depot', { exact: true }).fill('Nope');
  await view.getByLabel('Name of Orvalis Depot', { exact: true }).press('Escape');
  await expect(row(view, 'Orvalis Depot')).toBeVisible();

  await view.getByRole('button', { name: 'New family' }).click();
  await view.getByLabel('New skill family').fill('Quartz');
  await view.getByRole('button', { name: 'Add family' }).click();
  await view.getByRole('button', { name: 'New skill in Quartz' }).click();
  await view.getByLabel('New skill in Quartz').fill('Quartz Prüfung');
  await view.getByRole('button', { name: 'Add skill' }).click();
  await expect(row(view, 'Quartz Prüfung')).toContainText('0 people');

  await view.getByRole('button', { name: 'Actions for Quartz Prüfung' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page
    .getByRole('dialog', { name: 'Delete Quartz Prüfung?' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(gone(view, 'Quartz Prüfung')).toHaveCount(0);
});
