<script lang="ts">
  import { tick } from 'svelte';
  import { LIMITS } from '../core/limits';
  import { addLineUnit, managerByName, personKey, updateLineUnit } from '../core/lineEdit';
  import {
    groupLineLevel,
    isCompanyLevel,
    lineLevelIndex,
    lowestLineLevel,
  } from '../core/lineLevels';
  import { lineKind, lineTree, parentChoices } from '../core/lineStaff';
  import {
    lineSelection,
    unitLeaders,
    type LineKind,
    type LineLeader,
    type LineUnit,
    type Workspace,
  } from '../core/model';
  import { levels, translate as t } from '../i18n';
  import { lineLevelWord } from '../i18n/levels';
  import { activeTeamId, workspace } from './state/workspace';

  /**
   * Adds a line unit or changes one (#316): name, level (#399), the unit above it, the line
   * manager and the skill family. A company always sits at the top.
   */
  let { returnFocus }: { returnFocus?: () => void } = $props();
  const uid = $props.id();

  let dialog: HTMLDialogElement | undefined;
  let unit = $state<LineUnit | undefined>();
  let name = $state('');
  let parentId = $state('');
  let kind = $state<LineKind>('team');
  /** The level as shown when the dialog opened: only a level the user changes is stored. */
  let shownKind = $state<LineKind>('team');
  /**
   * The level as it will be stored, or undefined while a derived one stays derived. With own
   * levels (#408) every unit stores its level, so none has to be derived any more.
   */
  const chosenKind = $derived(
    $workspace.settings.lineLevels !== undefined || kind !== shownKind || unit?.kind !== undefined
      ? kind
      : undefined,
  );
  const company = $derived(isCompanyLevel($workspace.settings, kind));
  /**
   * The levels on offer (#408): a company level, or one not above the chosen parent's level (a
   * parent without a stored level counts as a group, as in `parentChoices`).
   */
  const kinds = $derived.by(() => {
    const above = $workspace.lineUnits?.find((u) => u.id === parentId);
    const from = above
      ? lineLevelIndex($workspace.settings, above.kind ?? groupLineLevel($workspace.settings))
      : -1;
    return $levels.lineLevels.filter((l, i) => l.company || i >= from || l.id === shownKind);
  });
  /**
   * The unit's leads and deputies by name (#578, #579): each an existing person, or a new one
   * created on save. `id` is the person the row showed when the dialog opened.
   */
  type LeaderRow = { name: string; role: LineLeader['role']; id?: string };
  let leaders = $state<LeaderRow[]>([]);
  let familyId = $state('');
  let error = $state('');
  let general = $state('');

  const choices = $derived(parentChoices($workspace, unit?.id, chosenKind));
  // A parent that does not fit the chosen level is dropped, and a level above the chosen parent's
  // gives way to the lowest one (#408).
  $effect(() => {
    if (parentId && !choices.some((u) => u.id === parentId)) parentId = '';
  });
  $effect(() => {
    if (!kinds.some((k) => k.id === kind)) kind = lowestLineLevel($workspace.settings);
  });
  const depth = $derived(new Map(lineTree($workspace).map((x) => [x.unit.id, x.depth])));
  const people = $derived(
    [...$workspace.people].sort((a, b) => a.name.localeCompare(b.name, $workspace.settings.locale)),
  );
  const families = $derived($workspace.skillFamilies ?? []);
  const known = $derived(new Set(people.map((p) => personKey(p.name))));
  const isNew = (row: LeaderRow) => row.name.trim() !== '' && !known.has(personKey(row.name));
  const focusRow = (i: number) =>
    dialog?.querySelector<HTMLInputElement>(`[id="${uid}-leader-${i}"]`)?.focus();

  async function addLeader() {
    leaders.push({ name: '', role: leaders.some((l) => l.role === 'lead') ? 'deputy' : 'lead' });
    await tick();
    focusRow(leaders.length - 1);
  }

  async function removeLeader(i: number) {
    leaders.splice(i, 1);
    if (leaders.length === 0) leaders.push({ name: '', role: 'lead' });
    await tick();
    focusRow(Math.min(i, leaders.length - 1));
  }

  /** Turns the rows into leaders, adding people for new names; blank rows are skipped. */
  function withLeaders(ws: Workspace, unitId: string): [Workspace, LineLeader[]] {
    let out = ws;
    const list: LineLeader[] = [];
    for (const row of leaders) {
      const [next, personId] = managerByName(out, row.name, unitId, row.id);
      out = next;
      if (personId) list.push({ personId, role: row.role });
    }
    return [out, list];
  }

  /** Opens the dialog for `of`, or to add a unit below `under`. */
  export async function show(of?: LineUnit, under?: string) {
    unit = of;
    name = of?.name ?? '';
    // A unit on the lowest level offers no place below it: then the new one starts at the top.
    const offered = parentChoices($workspace, of?.id).some((u) => u.id === under);
    parentId = of?.parentId ?? (offered ? under! : '');
    // New units and units of older files show their derived level; it is only stored once the
    // user picks another one, so a unit without a stored level can still get units below it.
    kind = of ? lineKind($workspace, of.id) : lowestLineLevel($workspace.settings);
    shownKind = kind;
    leaders = (of ? unitLeaders(of) : []).flatMap((l) => {
      const person = $workspace.people.find((p) => p.id === l.personId);
      return person ? [{ name: person.name, role: l.role, id: person.id }] : [];
    });
    if (leaders.length === 0) leaders = [{ name: '', role: 'lead' }];
    familyId =
      of?.skillFamilyId ??
      $workspace.lineUnits?.find((u) => u.id === (of?.parentId ?? under))?.skillFamilyId ??
      '';
    error = '';
    general = '';
    await tick();
    dialog?.showModal();
    dialog?.querySelector<HTMLInputElement>('input[type="text"]')?.select();
  }

  function submit(event: Event) {
    event.preventDefault();
    if (name.trim() === '') {
      error = 'team.error.empty';
      return;
    }
    const target = unit;
    const patch = {
      ...(chosenKind !== undefined ? { kind: chosenKind } : {}),
      // A company always sits at the top (#399).
      parentId: (company ? '' : parentId) || null,
      skillFamilyId: familyId || null,
    };
    let newId: string | undefined;
    const result = workspace.apply((ws) => {
      if (target) {
        const [withPeople, list] = withLeaders(ws, target.id);
        return updateLineUnit(withPeople, target.id, { name, ...patch, leaders: list });
      }
      const added = addLineUnit(ws, name, (company ? '' : parentId) || undefined);
      if (!added.ok) return added;
      const [withUnit, id] = added.value;
      newId = id;
      const [next, list] = withLeaders(withUnit, id);
      const done = updateLineUnit(next, id, { ...patch, leaders: list });
      return done.ok ? { ok: true, value: [done.value, id] as [typeof next, string] } : done;
    });
    if (!result.ok) {
      general = result.errors[0]?.key ?? 'error.type';
      return;
    }
    if (newId) activeTeamId.set(lineSelection(newId));
    dialog?.close();
  }
</script>

<dialog bind:this={dialog} aria-labelledby="{uid}-title" onclose={() => returnFocus?.()}>
  <form onsubmit={submit}>
    <h2 id="{uid}-title">
      {unit ? $t('line.unit.edit', { name: unit.name }) : $t('line.unit.add')}
    </h2>
    <div class="field">
      <label for="{uid}-name">{$t('line.unit.name')}</label>
      <input
        id="{uid}-name"
        type="text"
        bind:value={name}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? `${uid}-err` : undefined}
        oninput={() => (error = '')}
      />
      {#if error}
        <p class="field-error" id="{uid}-err">{$t(error, { path: $t('line.unit.name') })}</p>
      {/if}
    </div>
    <div class="field">
      <label for="{uid}-kind">{$t('line.unit.kind')}</label>
      <select
        id="{uid}-kind"
        bind:value={kind}
        aria-describedby={company ? `${uid}-kind-hint` : undefined}
      >
        {#each kinds as k (k.id)}
          <option value={k.id}>{k.word}</option>
        {/each}
      </select>
      {#if company}
        <p class="hint" id="{uid}-kind-hint">
          {$t('line.unit.company.hint', { name: name.trim() || lineLevelWord($levels, kind) })}
        </p>
      {/if}
    </div>
    <div class="field">
      <label for="{uid}-parent">{$t('line.unit.parent')}</label>
      <select
        id="{uid}-parent"
        bind:value={parentId}
        disabled={company}
        aria-describedby="{uid}-parent-hint"
      >
        <option value="">{$t('line.unit.top')}</option>
        {#each choices as u (u.id)}
          <option value={u.id}>{'\u00a0'.repeat((depth.get(u.id) ?? 0) * 3)}{u.name}</option>
        {/each}
      </select>
      <p class="hint" id="{uid}-parent-hint">
        {$t('line.unit.parent.hint', { company: $levels.lineCompany, team: $levels.lineTeam })}
      </p>
    </div>
    <fieldset class="field leaders" aria-describedby="{uid}-leaders-hint">
      <legend>{$t('line.unit.leaders')}</legend>
      <datalist id="{uid}-people">
        {#each people as p (p.id)}<option value={p.name}></option>{/each}
      </datalist>
      {#each leaders as row, i (i)}
        <div class="leader">
          <input
            id="{uid}-leader-{i}"
            type="text"
            list="{uid}-people"
            autocomplete="off"
            maxlength="200"
            placeholder={$t('line.unit.manager.placeholder')}
            aria-label={$t('line.unit.leader.name', { n: i + 1 })}
            aria-describedby="{uid}-leader-{i}-new"
            bind:value={row.name}
          />
          <select aria-label={$t('line.unit.leader.role', { n: i + 1 })} bind:value={row.role}>
            <option value="lead">{$t('line.unit.leader.lead')}</option>
            <option value="deputy">{$t('line.unit.leader.deputy')}</option>
          </select>
          <button
            type="button"
            class="remove"
            aria-label={$t('line.unit.leader.remove', { n: i + 1 })}
            onclick={() => removeLeader(i)}>×</button
          >
        </div>
        <p class="hint" id="{uid}-leader-{i}-new" role="status">
          {isNew(row) ? $t('line.unit.manager.new', { name: row.name.trim() }) : ''}
        </p>
      {/each}
      <button
        type="button"
        class="add"
        disabled={leaders.length >= LIMITS.leaders}
        onclick={addLeader}>{$t('line.unit.leader.add')}</button
      >
      <p class="hint" id="{uid}-leaders-hint">{$t('line.unit.manager.hint')}</p>
    </fieldset>
    <div class="field">
      <label for="{uid}-family">{$t('line.unit.family')}</label>
      <select id="{uid}-family" bind:value={familyId}>
        <option value="">{$t('line.unit.noFamily')}</option>
        {#each families as f (f.id)}
          <option value={f.id}>{f.name}</option>
        {/each}
      </select>
    </div>
    {#if general}
      <p class="field-error" role="alert">
        {$t(general, { path: name.trim() || $t('line.unit.parent') })}
      </p>
    {/if}
    <div class="actions">
      <button type="submit" class="primary"
        >{$t(unit ? 'team.dialog.confirm' : 'line.unit.create')}</button
      >
      <button type="button" onclick={() => dialog?.close()}>{$t('dialog.cancel')}</button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    min-width: min(24rem, calc(100vw - 2 * var(--space)));
    max-width: min(32rem, calc(100vw - 2 * var(--space)));
    padding: calc(var(--space) * 1.5);
    background: var(--bg);
    color: var(--text);
    border: 2px solid var(--border);
    border-radius: var(--radius);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.5);
  }
  h2 {
    margin-top: 0;
    font-size: 1.25rem;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin-bottom: var(--space);
  }
  input[type='text'],
  select {
    font: inherit;
    color: var(--text);
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0.4rem 0.5rem;
    min-width: 0;
    min-height: 2.5rem;
  }
  fieldset.leaders {
    border: 0;
    padding: 0;
    margin: 0 0 var(--space);
    min-width: 0;
  }
  legend {
    padding: 0;
    margin-bottom: 0.25rem;
  }
  .leader {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .leader input {
    flex: 1 1 8rem;
  }
  .remove {
    min-width: 2.5rem;
  }
  .add {
    align-self: flex-start;
  }
  .hint:empty {
    display: none;
  }
  .hint {
    margin: 0;
    font-size: 0.85rem;
    color: var(--text-muted);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: flex-end;
    margin-top: var(--space);
  }
</style>
