import { expect, test, type Page } from '@playwright/test';
import { currentUnit } from './helpers';

/** The switcher's actions; the example names its levels Platform / Product. */
async function rename(page: Page) {
  await page.locator('.switcher').getByRole('button', { name: 'Product actions' }).click();
  await page.locator('.switcher').getByRole('button', { name: 'Rename line', exact: true }).click();
}

/**
 * The line's root has a name of its own (#417): sister companies of one group staff a product
 * organisation that is called differently.
 */
test('the line root is named apart from the product organisation', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the large line example' }).click();
  await expect(currentUnit(page)).toHaveText('Velmora Platforms');
  const worlds = page.getByRole('radiogroup', { name: 'World' });
  await worlds.getByRole('radio', { name: 'Line' }).click();
  await expect(currentUnit(page)).toHaveText('Velmora Group');

  await rename(page);
  const dialog = page.getByRole('dialog', { name: 'Rename line' });
  await expect(dialog.getByLabel('Line name')).toHaveValue('Velmora Group');
  await dialog.getByLabel('Line name').fill('Velmora Holding');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(currentUnit(page)).toHaveText('Velmora Holding');

  // The product organisation keeps its own name.
  await worlds.getByRole('radio', { name: 'Products' }).click();
  await expect(currentUnit(page)).toHaveText('Velmora Platforms');

  // Without its own name the line shows the organisation's again.
  await worlds.getByRole('radio', { name: 'Line' }).click();
  await rename(page);
  await dialog.getByLabel('Line name').fill('');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(currentUnit(page)).toHaveText('Velmora Platforms');
});

/**
 * A line set up by its name only (#567) is renamed from its actions. The root shows the line's
 * name, so its menu offers only that name: renaming the product organisation there showed no
 * change. Clearing the name is refused, as the line would be gone.
 */
test('a line without line teams is renamed from its actions', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Line management' }).first().click();
  const setup = page.getByRole('dialog', { name: 'Set up line teams' });
  await setup.getByLabel('Name of the line').fill('Nordlicht Group');
  await setup.getByRole('button', { name: 'Next' }).click();
  await setup.getByRole('button', { name: 'Create' }).click();
  await expect(currentUnit(page)).toHaveText('Nordlicht Group');

  await page
    .locator('.switcher')
    .getByRole('button', { name: /actions$/ })
    .click();
  const menu = page.locator('.switcher');
  await expect(menu.getByRole('button', { name: 'Rename organisation' })).toHaveCount(0);
  await menu.getByRole('button', { name: 'Rename line', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Rename line' });
  await dialog.getByLabel('Line name').fill('Polarlicht Group');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
  await expect(currentUnit(page)).toHaveText('Polarlicht Group');

  await page
    .locator('.switcher')
    .getByRole('button', { name: /actions$/ })
    .click();
  await menu.getByRole('button', { name: 'Rename line', exact: true }).click();
  await dialog.getByLabel('Line name').fill('');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog.getByText(/required/i)).toBeVisible();
  await expect(currentUnit(page)).toHaveText('Polarlicht Group');
});
