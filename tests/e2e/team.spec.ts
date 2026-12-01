import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  deleteAllUnits,
  openExample,
  openFixture,
  openWorkspaceFile,
  openTeamView,
  openPeoplePool,
  useFileFallback,
  teamAction,
  pickUnit,
  currentUnit,
  unitNames,
  setLanguage,
} from './helpers';

test.use({ locale: 'en-US' });
test.beforeEach(async ({ page }) => {
  await useFileFallback(page);
});

const panel = (page: Page) => page.getByRole('tabpanel', { name: 'Team' });

async function addTeam(page: Page, name: string) {
  await teamAction(page, 'Add team');
  const dialog = page.getByRole('dialog', { name: 'Add team' });
  await dialog.getByLabel('Team name').fill(name);
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();
}

test('a new team is selected and shows an empty members list with a hint', async ({ page }) => {
  await openExample(page);
  await openTeamView(page);
  await addTeam(page, 'Team B');
  await expect(currentUnit(page)).toHaveText('Team B');
  await expect(panel(page).getByText('No members yet')).toBeVisible();
  await expect(panel(page).getByRole('list', { name: /^Members of/ })).toHaveCount(0);
});

test('the team switcher changes what the team view shows', async ({ page }) => {
  await openExample(page);
  await openTeamView(page);
  await expect(panel(page).getByRole('list', { name: 'Members of Team Alpha' })).toBeVisible();
  await pickUnit(page, 'Team Beta');
  await expect(panel(page).getByRole('list', { name: 'Members of Team Beta' })).toBeVisible();
});

test('selecting a person states that all teams are shown', async ({ page }) => {
  await openExample(page);
  await openTeamView(page);
  await addTeam(page, 'Team B');
  await panel(page).getByLabel('Person', { exact: true }).fill('Alex');
  await panel(page).getByLabel('Role', { exact: true }).selectOption({ label: 'Product Owner' });
  await panel(page).getByRole('button', { name: 'Add member' }).click();
  await expect(panel(page).getByRole('list', { name: /^Members of/ })).toContainText('Alex');

  // The filters live above Calendar, Weeks and Load only.
  await expect(page.locator('.context')).toBeHidden();
  await page.getByRole('tab', { name: 'Calendar' }).click();
  await expect(page.getByText('All teams')).toHaveCount(0);
  const bar = page.locator('.context');
  await bar.getByLabel('Person').selectOption({ label: 'Alex' });
  await expect(page.getByText('All teams')).toBeVisible();
  await bar.getByLabel('Person').selectOption({ label: 'All' });
  await expect(page.getByText('All teams')).toHaveCount(0);
});

test('a member that already exists is refused inline', async ({ page }) => {
  await openExample(page);
  await openTeamView(page);
  const person = panel(page).getByLabel('Person', { exact: true });
  await person.fill('Alex');
  await panel(page).getByLabel('Role', { exact: true }).selectOption({ label: 'Product Owner' });
  await panel(page).getByRole('button', { name: 'Add member' }).click();
  await expect(panel(page).getByText('already has this role')).toBeVisible();
  await expect(person).toHaveAttribute('aria-invalid', 'true');
  await expect(person).toHaveAttribute('aria-describedby', /.+/);
  await panel(page).getByRole('button', { name: 'Remove Alex (Product Owner)' }).click();
  await expect(panel(page).getByText('already has this role')).toHaveCount(0);
  await expect(panel(page).getByRole('list', { name: /^Members of/ })).not.toContainText(
    'Product Owner',
  );
});

test('removing or renaming the assumption used by scaling shows an inline error', async ({
  page,
}) => {
  await openFixture(page);
  await openTeamView(page);
  await expect(panel(page).getByLabel('Value of assumption stories')).toHaveValue('8');
  await panel(page).getByRole('button', { name: 'Remove assumption stories' }).click();
  const key = panel(page).getByLabel('Name of assumption stories');
  await expect(panel(page).getByText('Still in use: stories')).toBeVisible();
  await expect(key).toHaveAttribute('aria-invalid', 'true');
  await expect(key).toHaveAttribute('aria-describedby', /.+/);

  // Renaming is allowed and updates the scaling rule, so the new key is then in use too.
  await key.fill('tickets');
  await key.blur();
  await expect(panel(page).getByLabel('Name of assumption tickets')).toBeFocused();
  await expect(panel(page).locator('.field-error', { hasText: 'Still in use' })).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Remove assumption tickets' }).click();
  await expect(panel(page).getByText('Still in use: tickets')).toBeVisible();
});

test('assumptions are added, changed, renamed to a free name only, and removed', async ({
  page,
}) => {
  await openFixture(page);
  await openTeamView(page);
  await panel(page).getByLabel('New name').fill('bugs');
  await panel(page).getByLabel('New value').fill('2.5');
  await panel(page).getByRole('button', { name: 'Add assumption' }).click();
  await expect(panel(page).getByLabel('Value of assumption bugs')).toHaveValue('2.5');

  await panel(page).getByLabel('Value of assumption bugs').fill('4');
  await panel(page).getByLabel('Value of assumption bugs').blur();
  await expect(panel(page).getByLabel('Value of assumption bugs')).toHaveValue('4');

  const key = panel(page).getByLabel('Name of assumption bugs');
  await key.fill('stories');
  await key.blur();
  await expect(panel(page).getByText('already is an assumption with this name')).toBeVisible();
  await expect(key).toHaveValue('stories');

  await panel(page).getByLabel('New name').fill('bugs');
  await panel(page).getByLabel('New value').fill('');
  await panel(page).getByRole('button', { name: 'Add assumption' }).click();
  await expect(
    panel(page).getByText('already is an assumption with this name').first(),
  ).toBeVisible();

  await key.fill('defects');
  await key.blur();
  await panel(page).getByRole('button', { name: 'Remove assumption defects' }).click();
  await expect(panel(page).getByLabel('Name of assumption defects')).toHaveCount(0);
});

test('Plan another team runs the wizard and keeps known people', async ({ page }) => {
  await openExample(page);
  await openTeamView(page);
  const before = await page.getByLabel('Person', { exact: true }).first().locator('option').count();
  await teamAction(page, 'Plan another team');
  const dialog = page.getByRole('dialog', { name: 'Plan another team' });
  await dialog.getByRole('radio', { name: 'Kanban', exact: true }).check();
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByLabel('Team name').fill('Team Gamma');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await expect(dialog.getByText('Step 3 of 3')).toBeVisible();
  const hint = await dialog.getByText(/Already in this file: /).textContent();
  const known = /Already in this file: ([^,.]+)/.exec(hint ?? '')?.[1];
  expect(known).toBeTruthy();
  // The wizard sits outside the context bar, so the bar's small uppercase labels stay out of it.
  await expect(dialog.locator('label').first()).toHaveCSS('text-transform', 'none');
  await dialog.locator('input[type="text"]').first().fill(known!);
  await dialog.getByRole('button', { name: 'Create team' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('region', { name: 'Your team is ready' })).toBeVisible();
  await openTeamView(page);
  await expect(currentUnit(page)).toHaveText('Team Gamma');
  await expect(panel(page).getByRole('list', { name: /^Members of/ })).toContainText(known!);
  await expect(page.getByLabel('Person', { exact: true }).first().locator('option')).toHaveCount(
    before,
  );
});

test('deleting a team needs confirmation', async ({ page }) => {
  await openExample(page);
  await openTeamView(page);
  await teamAction(page, 'Delete team');
  const dialog = page.getByRole('dialog', { name: 'Delete Team Alpha?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  // The example's area and its four teams.
  await expect(unitNames(page)).toHaveCount(5);

  await teamAction(page, 'Delete team');
  await dialog.getByRole('button', { name: 'Delete team' }).click();
  await expect(unitNames(page)).toHaveCount(4);
  await expect(currentUnit(page)).toHaveText('Team Beta');

  await deleteAllUnits(page);
  await expect(currentUnit(page)).toHaveCount(0);
  await expect(page.getByLabel('Role', { exact: true })).toHaveCount(0);
  await expect(panel(page).getByRole('heading', { name: 'No teams yet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add team' })).toBeFocused();
});

test('adding and renaming a team works by keyboard alone', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Team', exact: true }).click();
  await page.getByRole('button', { name: 'Add team' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByLabel('Team name')).toBeFocused();
  await page.keyboard.type('Keys');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The new team's card replaces the button; focus lands on its actions.
  const actions = page.getByRole('button', { name: 'Team actions' });
  await expect(actions).toBeFocused();
  await expect(currentUnit(page)).toHaveText('Keys');

  // The actions open with Enter, the first one takes focus, Escape closes them again.
  await page.keyboard.press('Enter');
  await expect(actions).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Plan another team' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(actions).toHaveAttribute('aria-expanded', 'false');
  await expect(actions).toBeFocused();

  // Wait until the opened menu has focused its first item, or that focus move can come
  // after ours and Enter or Space would then press "Plan another team".
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Plan another team' })).toBeFocused();
  await page.getByRole('button', { name: 'Rename team' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByLabel('Team name')).toHaveValue('Keys');
  await page.keyboard.type('Board');
  await page.keyboard.press('Enter');
  await expect(currentUnit(page)).toHaveText('Board');
  await expect(actions).toBeFocused();

  // Empty names are refused and Escape cancels.
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Plan another team' })).toBeFocused();
  await page.getByRole('button', { name: 'Rename team' }).focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Team name').fill('');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Team name')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('must not be empty')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(currentUnit(page)).toHaveText('Board');
});

test('a role filter is reset when the role is replaced and deleted', async ({ page }) => {
  await openExample(page);
  await page.locator('.context').getByLabel('Role').selectOption({ label: 'Developer' });
  await page.getByRole('tab', { name: 'Team', exact: true }).click();
  await openPeoplePool(page);
  await page.getByRole('button', { name: 'Delete Developer' }).click();
  await page
    .getByRole('dialog', { name: 'Replace Developer' })
    .getByRole('button', { name: 'Replace' })
    .click();
  await expect(page.locator('.context').getByLabel('Role')).toHaveValue('');
});

for (const locale of ['de', 'en'] as const) {
  test(`axe finds no violations in the team view (${locale})`, async ({ page }) => {
    await openExample(page);
    await setLanguage(page, locale);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await page.locator('#tab-team').click();
    const axe = () =>
      new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
    expect((await axe()).violations).toEqual([]);

    // The team actions, open.
    await page.locator('.switcher .toggle').click();
    expect((await axe()).violations).toEqual([]);

    // Name dialog, with an error shown.
    await page.locator('.switcher .menu button').nth(4).click();
    await page.getByRole('dialog').getByRole('textbox').fill('');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog').getByRole('textbox')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect((await axe()).violations).toEqual([]);
    await page.keyboard.press('Escape');

    // Confirm dialog.
    await page.locator('.switcher .toggle').click();
    await page.locator('.switcher .menu button').nth(6).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect((await axe()).violations).toEqual([]);
    await page.keyboard.press('Escape');

    // Inline errors in the panel.
    await page.locator('#panel-team input[type="number"]').first().fill('-1');
    await page.locator('#panel-team input[type="number"]').first().blur();
    await expect(page.locator('#panel-team .field-error').first()).toBeVisible();
    expect((await axe()).violations).toEqual([]);
  });
}

test('the filter follows the active team', async ({ page }) => {
  await openExample(page);
  await pickUnit(page, 'Team Beta');
  await expect(page.getByText('All teams')).toHaveCount(0);
  await expect(page.locator('.context').getByLabel('Person')).toHaveValue('');
  await page.locator('.context').getByLabel('Person').selectOption({ label: 'Sam' });
  await expect(page.getByText('All teams')).toBeVisible();
  await pickUnit(page, 'Team Alpha');
  await expect(page.getByText('All teams')).toBeVisible();
});

test('a duplicated team is named in the UI language', async ({ page }) => {
  await openExample(page);
  await setLanguage(page, 'de');
  await page.getByRole('button', { name: 'Team-Aktionen' }).click();
  await page.getByRole('button', { name: 'Team duplizieren' }).click();
  await expect(currentUnit(page)).toHaveText('Team Alpha (Kopie)');
});

test('team actions return focus to their button and close when focus leaves', async ({ page }) => {
  await openExample(page);
  const actions = page.getByRole('button', { name: 'Team actions' });
  await actions.click();
  await page.getByRole('button', { name: 'Duplicate team' }).click();
  await expect(actions).toBeFocused();

  await actions.click();
  await page.getByRole('button', { name: 'Delete team' }).click();
  await page
    .getByRole('dialog', { name: /^Delete / })
    .getByRole('button', { name: 'Cancel' })
    .click();
  await expect(actions).toBeFocused();

  await actions.press('Enter');
  await expect(actions).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Delete team' }).focus();
  await page.keyboard.press('Tab');
  await expect(actions).toHaveAttribute('aria-expanded', 'false');
});

test('the sidebar does not scroll past its content', async ({ page }) => {
  // Tall enough for the whole sidebar; the drifting glow must not add a scroll area of its own.
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openExample(page);
  const sidebar = page.locator('.sidebar');
  const overflow = await sidebar.evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('people and roles are created in the team view, hours count per team', async ({ page }) => {
  await openExample(page);
  await openTeamView(page);
  const team = panel(page);
  await openPeoplePool(page);
  await team.getByLabel('New person name').fill('Noa');
  await team.getByLabel('New person name').press('Enter');
  await expect(
    team.getByRole('listitem').filter({ has: page.getByRole('textbox', { name: /Noa/ }) }),
  ).toContainText('not assigned yet');
  await team.getByLabel('Person', { exact: true }).fill('Noa');
  await team.getByLabel('Hrs/week in team').fill('12');
  await team.getByRole('button', { name: 'Add member' }).click();
  await expect(team.getByLabel('Weekly hours of Noa in Team Alpha')).toHaveValue('12');
  await expect(team.getByText('Team Alpha 12 h', { exact: true })).toBeVisible();
  // Alex is in both example teams with 16 h each.
  await expect(team.getByText('Team Alpha 16 h · Team Beta 16 h · Σ 32 h')).toBeVisible();
});

test('the people pool names the area of people who work in an area (#252)', async ({ page }) => {
  await openExample(page);
  await openTeamView(page);
  const team = panel(page);
  await openPeoplePool(page);
  const row = (name: string) =>
    team.getByRole('listitem').filter({ has: page.getByRole('textbox', { name }) });
  // Jordan leads the Commerce area and is in no team; Kim is in Team Gamma and the area.
  await expect(row('Jordan')).toContainText('Commerce (area) 8 h');
  await expect(row('Jordan')).not.toContainText('not assigned yet');
  await expect(row('Kim')).toContainText('Team Gamma 32 h · Commerce (area) 4 h · Σ 36 h');
  await setLanguage(page, 'de');
  await openPeoplePool(page);
  await expect(
    page
      .locator('#panel-team')
      .getByRole('listitem')
      .filter({ has: page.getByRole('textbox', { name: 'Jordan' }) }),
  ).toContainText('Commerce (Bereich) 8 h');
});

test('the team view folds the workspace-wide people and roles away (#231)', async ({ page }) => {
  await openExample(page);
  await openTeamView(page);
  const team = panel(page);
  const people = team.getByRole('region', { name: 'People', exact: true });
  await expect(team.getByText('All people and roles in this file')).toBeVisible();
  await expect(team.getByText('6 people, 4 roles')).toBeVisible();
  await expect(people).toBeHidden();
  await expect(team.getByRole('region', { name: 'Roles', exact: true })).toBeHidden();
  await openPeoplePool(page);
  await expect(people).toBeVisible();
});

test('the folded people and roles open by themselves while there are no roles', async ({
  page,
}) => {
  await page.goto('/');
  await openTeamView(page);
  await teamAction(page, 'Add team');
  const dialog = page.getByRole('dialog', { name: 'Add team' });
  await dialog.getByLabel('Team name').fill('Alpha');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText('First create a role under Roles below.')).toBeVisible();
  await expect(page.getByLabel('New role name')).toBeVisible();
});

test('roles explain the owner choice and suggest a Scrum Master for a sprint team', async ({
  page,
}) => {
  const ws = JSON.parse(readFileSync('src/data/examples/example.caldence.json', 'utf8'));
  ws.settings.locale = 'en';
  ws.roles.find((r: { id: string }) => r.id === 'role-sm').name = 'Facilitator';
  await page.goto('/');
  await openWorkspaceFile(page, ws);
  await pickUnit(page, 'Team Alpha');
  await openTeamView(page);
  await openPeoplePool(page);
  const team = panel(page);
  await expect(
    team.getByRole('combobox', { name: 'Owner tandem of Developer' }),
  ).toHaveAccessibleDescription(/business half \(e\.g\. Product Owner\)/);
  const suggest = team.locator('[data-suggest-scrum-master]');
  await expect(suggest).toContainText('Your cadence is Sprint, but there is no Scrum Master role.');
  const roleNames = () =>
    team
      .getByRole('region', { name: 'Roles', exact: true })
      .locator('li input')
      .evaluateAll((es) => es.map((e) => (e as HTMLInputElement).value));
  // Nothing is created until the click.
  expect(await roleNames()).not.toContain('Scrum Master');
  await suggest.getByRole('button', { name: 'Add Scrum Master' }).click();
  await expect(suggest).toHaveCount(0);
  expect(await roleNames()).toContain('Scrum Master');
});
