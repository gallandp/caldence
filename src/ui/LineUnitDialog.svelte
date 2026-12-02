<script lang="ts">
  import { tick } from 'svelte';
  import { addLineUnit, managerByName, personKey, updateLineUnit } from '../core/lineEdit';
  import {
    groupLineLevel,
    isCompanyLevel,
    lineLevelIndex,
    lowestLineLevel,
  } from '../core/lineLevels';
  import { lineKind, lineTree, parentChoices } from '../core/lineStaff';
  import { lineSelection, type LineKind, type LineUnit } from '../core/model';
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
  /** The manager by name (#578): an existing person, or a new one created on save. */
  let managerName = $state('');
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
  const newManager = $derived(
    managerName.trim() !== '' && !people.some((p) => personKey(p.name) === personKey(managerName)),
  );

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
    managerName = $workspace.people.find((p) => p.id === of?.managerPersonId)?.name ?? '';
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
        const [withManager, managerPersonId] = managerByName(
          ws,
          managerName,
          target.id,
          target.managerPersonId,
        );
        return updateLineUnit(withManager, target.id, {
          name,
          ...patch,
          managerPersonId: managerPersonId ?? null,
        });
      }
      const added = addLineUnit(ws, name, (company ? '' : parentId) || undefined);
      if (!added.ok) return added;
      const [withUnit, id] = added.value;
      newId = id;
      const [next, managerPersonId] = managerByName(withUnit, managerName, id);
      const done = updateLineUnit(next, id, { ...patch, managerPersonId: managerPersonId ?? null });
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
    <div class="field">
      <label for="{uid}-manager">{$t('line.unit.manager')}</label>
      <input
        id="{uid}-manager"
        type="text"
        list="{uid}-people"
        autocomplete="off"
        placeholder={$t('line.unit.manager.placeholder')}
        bind:value={managerName}
        maxlength="200"
        aria-describedby="{uid}-manager-hint"
      />
      <datalist id="{uid}-people">
        {#each people as p (p.id)}<option value={p.name}></option>{/each}
      </datalist>
      <p class="hint" id="{uid}-manager-hint">{$t('line.unit.manager.hint')}</p>
      <p class="hint" role="status">
        {newManager ? $t('line.unit.manager.new', { name: managerName.trim() }) : ''}
      </p>
    </div>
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
