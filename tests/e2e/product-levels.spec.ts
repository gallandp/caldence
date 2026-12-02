import { expect, test } from '@playwright/test';
import { openExample, teamAction, useFileFallback } from './helpers';

test.use({ locale: 'en-US' });
test.beforeEach(async ({ page }) => {
  await useFileFallback(page);
});

test('own product levels: an area inside an area shows nested in the switcher (#541)', async ({
  page,
}) => {
  await openExample(page);
  await page.getByRole('tab', { name: 'Settings', exact: true }).click();
  const levels = page.getByRole('region', { name: 'Levels of the product organisation' });
  await levels.getByRole('button', { name: 'Add level above' }).click();
  const top = levels.getByLabel('Name of product level 1');
  await top.fill('Portfolio');
  await top.press('Tab');
  await expect(levels.getByRole('listitem')).toHaveCount(3);

  await teamAction(page, 'Add area');
  let dialog = page.getByRole('dialog', { name: 'Add area' });
  await dialog.getByLabel('Area name').fill('Norden');
  await dialog.getByLabel('Level', { exact: true }).selectOption({ label: 'Portfolio' });
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toBeHidden();

  await teamAction(page, 'Add area');
  dialog = page.getByRole('dialog', { name: 'Add area' });
  await dialog.getByLabel('Area name').fill('Kestrel');
  await dialog.getByLabel('Inside').selectOption({ label: 'Norden (Portfolio)' });
  await dialog.getByRole('checkbox', { name: 'Team Alpha' }).check();
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toBeHidden();

  // The switcher lists Kestrel inside Norden, Team Alpha inside Kestrel; Norden counts it.
  const norden = page
    .locator('.switcher .list li')
    .filter({ has: page.locator(':scope > button .opt-name', { hasText: 'Norden' }) });
  await expect(norden.locator('.kids .opt-name', { hasText: 'Kestrel' })).toHaveCount(1);
  await expect(norden.locator('.kids .opt-name', { hasText: 'Team Alpha' })).toHaveCount(1);
  await expect(norden.locator(':scope > button .count')).toContainText('1');
});
