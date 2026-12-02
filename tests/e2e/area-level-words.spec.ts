import { expect, test } from '@playwright/test';
import { lineExampleWorkspace } from '../../src/data/examples/line-example';
import { pickUnit, useFileFallback } from './helpers';

test.use({ locale: 'en-US' });

// Texts about one area name its own level, not always the area level (#585).
test('an area on its own level is called by that level', async ({ page }) => {
  const ws = lineExampleWorkspace('en');
  ws.settings.productLevels = [{ id: 'pf', name: 'Portfolio' }, { id: 'area' }, { id: 'team' }];
  ws.areas.forEach((a) => {
    a.level = 'area';
    a.parentId = 'pf-north';
  });
  ws.areas.push({
    id: 'pf-north',
    name: 'North',
    level: 'pf',
    teamIds: [],
    members: [],
    memberHours: {},
    cycles: [],
    events: [],
  });
  ws.view = { unit: 'pf-north', page: 'team' };
  await useFileFallback(page);
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await (
    await chooser
  ).setFiles({
    name: 'levels.caldence.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(ws)),
  });
  await pickUnit(page, 'North');
  await page.getByRole('tab', { name: 'Portfolio', exact: true }).click();
  await expect(page.locator('#panel-team .eyebrow-text')).toHaveText('Portfolio');
  await expect(page.locator('.switcher .meta')).toContainText('Portfolio ·');
});

test('a named area level is used in the tab and the switcher', async ({ page }) => {
  const ws = lineExampleWorkspace('en');
  ws.settings.productLevels = [{ id: 'area', name: 'Tribe' }, { id: 'team' }];
  const first = ws.areas[0]!;
  await useFileFallback(page);
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await (
    await chooser
  ).setFiles({
    name: 'tribe.caldence.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(ws)),
  });
  await pickUnit(page, first.name);
  await expect(page.getByRole('tab', { name: 'Tribe', exact: true })).toBeVisible();
  await expect(page.locator('.switcher .meta')).toContainText('Tribe ·');
});
