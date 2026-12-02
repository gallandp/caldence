<script lang="ts">
  import { tick } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import { removeSkill, removeSkillFamily } from '../../core/line';
  import {
    addExperienceLevel,
    addSkill,
    addSkillFamily,
    experienceLevelUsage,
    familyUsage,
    levelSpread,
    mergeSkill,
    moveExperienceLevel,
    removeExperienceLevel,
    renameExperienceLevel,
    renameSkill,
    renameSkillFamily,
    setSkillHolders,
    setSkillLevel,
    skillFigures,
    skillUsage,
  } from '../../core/lineEdit';
  import type { Workspace } from '../../core/model';
  import type { Result } from '../../core/validate';
  import { formatNumber, locale, translate as t } from '../../i18n';
  import { workspace } from '../state/workspace';
  import ConfirmDialog, { type Choice } from './ConfirmDialog.svelte';
  import RowMenu from './RowMenu.svelte';

  /**
   * The skill catalog of the line (#592, before in a dialog #316/#389): skills per family with
   * who holds them, the current demand and a shortage hint; add, rename, merge and delete skills
   * and families, and give a skill to several people at once or take it from them. Optional
   * experience levels (#593), the same for all skills, rank who holds a skill; without them skills
   * are plain tags (epic #314). Every change can be undone with Ctrl+Z.
   */
  let { prefer }: { prefer?: string } = $props();
  const uid = $props.id();

  let query = $state('');
  let newFamily = $state('');
  let newSkill = $state<Record<string, string>>({});
  let error = $state('');
  let deleting = $state<string | null>(null);
  let deletingFamily = $state<string | null>(null);
  let mergeFrom = $state('');
  let mergeInto = $state('');
  let merging = $state(false);
  let newLevel = $state('');
  let deletingLevel = $state<string | null>(null);
  // On-demand editing (#598): names are text until "Rename"; adding opens one field.
  let editing = $state<string | null>(null);
  let addingFamily = $state(false);
  let addingIn = $state<string | null>(null);
  let levelsDialog: HTMLDialogElement | undefined = $state();
  let levelsButton: HTMLElement | null = null;
  let mergeDialog: HTMLDialogElement | undefined = $state();
  const focusOnMount = (node: HTMLInputElement) => {
    node.focus();
    node.select();
  };
  function renameKey(event: KeyboardEvent) {
    const input = event.currentTarget as HTMLInputElement;
    if (event.key === 'Enter') input.blur();
    if (event.key === 'Escape') {
      event.stopPropagation();
      editing = null;
      error = '';
    }
  }
  function renameCommit(
    event: FocusEvent,
    change: (w: Workspace, value: string) => Result<Workspace>,
  ) {
    if (editing === null) return;
    const input = event.currentTarget as HTMLInputElement;
    // A failed rename keeps the field focused, so Enter fixes and Escape cancels (#598).
    if (apply((w) => change(w, input.value)).ok) editing = null;
    else queueMicrotask(() => input.isConnected && input.focus());
  }
  async function openMerge(id: string) {
    mergeFrom = id;
    mergeInto = '';
    await tick();
    mergeDialog?.showModal();
  }

  const ws = $derived($workspace);
  // The unit's own family first, so a line team sees its skills at the top.
  const families = $derived(
    [...(ws.skillFamilies ?? [])].sort((a, b) => Number(b.id === prefer) - Number(a.id === prefer)),
  );
  const allSkills = $derived(ws.skills ?? []);
  const figures = $derived(skillFigures(ws));
  const needle = $derived(query.trim().toLocaleLowerCase());
  const familyMatches = (name: string) =>
    needle !== '' && name.toLocaleLowerCase().includes(needle);
  const shown = (familyId: string, familyName: string) =>
    allSkills.filter(
      (s) =>
        s.familyId === familyId &&
        (needle === '' || familyMatches(familyName) || s.name.toLocaleLowerCase().includes(needle)),
    );
  const nameOf = (id: string) => allSkills.find((s) => s.id === id)?.name ?? id;
  const fte = (n: number) => formatNumber($locale, n, 1);
  const xLevels = $derived(ws.experienceLevels ?? []);
  const levelName = (id: string | null) => xLevels.find((l) => l.id === id)?.name ?? '';
  const spreadText = (skillId: string) =>
    levelSpread(ws, skillId)
      .map((x) => $t('line.skills.spread', { n: x.n, stage: x.name }))
      .join(', ');
  function onAddLevel(event: Event) {
    event.preventDefault();
    if (apply((w) => addExperienceLevel(w, newLevel)).ok) newLevel = '';
  }
  function onConfirmLevel(choice: Choice) {
    const id = deletingLevel;
    deletingLevel = null;
    if (choice === 'save' && id) apply((w) => ({ ok: true, value: removeExperienceLevel(w, id) }));
  }
  const levelMessage = (id: string) => {
    const n = experienceLevelUsage(ws, id);
    if (n === 0) return $t('line.skills.levels.delete.unused');
    return n === 1
      ? $t('line.skills.levels.delete.usedOne')
      : $t('line.skills.levels.delete.used', { n });
  };

  function apply(change: (ws: Workspace) => Result<Workspace> | Result<[Workspace, string]>) {
    const result = workspace.apply(change);
    error = result.ok ? '' : (result.errors[0]?.key ?? 'error.type');
    return result;
  }

  function onAddFamily(event: Event) {
    event.preventDefault();
    if (apply((w) => addSkillFamily(w, newFamily)).ok) {
      newFamily = '';
      addingFamily = false;
    }
  }
  function onAddSkill(familyId: string, event: Event) {
    event.preventDefault();
    if (apply((w) => addSkill(w, familyId, newSkill[familyId] ?? '')).ok) newSkill[familyId] = '';
    // The field stays open for the next skill; Escape or Cancel closes it.
  }
  function onConfirmMerge(choice: Choice) {
    merging = false;
    if (choice !== 'save') return;
    const from = mergeFrom;
    const into = mergeInto;
    if (apply((w) => mergeSkill(w, from, into)).ok) mergeFrom = mergeInto = '';
  }
  function onConfirmDelete(choice: Choice) {
    const id = deleting;
    deleting = null;
    if (choice === 'save' && id) apply((w) => ({ ok: true, value: removeSkill(w, id) }));
  }
  function onConfirmFamily(choice: Choice) {
    const id = deletingFamily;
    deletingFamily = null;
    if (choice === 'save' && id) apply((w) => ({ ok: true, value: removeSkillFamily(w, id) }));
  }

  const peopleText = (n: number) => $t(n === 1 ? 'org.people.one' : 'org.people.other', { n });
  const demandsText = (n: number) =>
    $t(n === 1 ? 'line.skills.demands.one' : 'line.skills.demands.other', { n });
  const familyName = (id: string | null) => families.find((f) => f.id === id)?.name ?? '';
  const familyMessage = (id: string) => {
    const u = familyUsage(ws, id);
    const parts = [
      u.skills > 0
        ? $t(u.skills === 1 ? 'line.skills.count.one' : 'line.skills.count.other', { n: u.skills })
        : '',
      u.people > 0 ? peopleText(u.people) : '',
      u.demands > 0 ? demandsText(u.demands) : '',
      u.areas > 0 ? $t('line.skills.usage.areas', { n: u.areas }) : '',
      u.lineUnits > 0 ? $t('line.skills.usage.lineUnits', { n: u.lineUnits }) : '',
    ].filter(Boolean);
    return parts.length === 0
      ? $t('line.skills.deleteFamily.unused')
      : $t('line.skills.deleteFamily.message', { usage: parts.join(' · ') });
  };
  const usageText = (id: string) => {
    const u = skillUsage(ws, id);
    return [peopleText(u.people), u.demands > 0 ? demandsText(u.demands) : '']
      .filter(Boolean)
      .join(' · ');
  };

  // Several people at once (#592): the people list ticks who holds the skill; saving applies it.
  let holdersDialog: HTMLDialogElement | undefined = $state();
  let holdersOf = $state('');
  let holderQuery = $state('');
  const picked = new SvelteSet<string>();
  /** person id -> level id ('' = none), for ticked people (#593). */
  const levelOf = new SvelteMap<string, string>();
  let holdersButton: HTMLElement | null = null;
  const people = $derived([...ws.people].sort((a, b) => a.name.localeCompare(b.name)));
  const shownPeople = $derived(
    holderQuery.trim() === ''
      ? people
      : people.filter((p) =>
          p.name.toLocaleLowerCase().includes(holderQuery.trim().toLocaleLowerCase()),
        ),
  );

  async function openHolders(skillId: string, event: Event) {
    holdersButton = event.currentTarget as HTMLElement;
    holdersOf = skillId;
    holderQuery = '';
    picked.clear();
    levelOf.clear();
    for (const p of ws.people)
      if (p.skillIds?.includes(skillId)) {
        picked.add(p.id);
        levelOf.set(p.id, p.skillLevels?.[skillId] ?? '');
      }
    await tick();
    holdersDialog?.showModal();
  }
  function levelAll(event: Event) {
    const select = event.currentTarget as HTMLSelectElement;
    for (const id of picked) levelOf.set(id, select.value);
    select.value = 'keep';
  }
  function pickShown(on: boolean) {
    for (const p of shownPeople) {
      if (on) picked.add(p.id);
      else picked.delete(p.id);
    }
  }
  function saveHolders() {
    const id = holdersOf;
    const add = [...picked];
    const drop = ws.people.filter((p) => !picked.has(p.id)).map((p) => p.id);
    const result = apply((w) => {
      const on = setSkillHolders(w, id, add, true);
      let next = on.ok ? setSkillHolders(on.value, id, drop, false) : on;
      // Then the levels of the ticked, one call per level (#593).
      for (const level of ['', ...xLevels.map((l) => l.id)]) {
        if (!next.ok) break;
        const who = add.filter((p) => (levelOf.get(p) ?? '') === level);
        next = setSkillLevel(next.value, id, who, level || null);
      }
      return next;
    });
    if (result.ok) holdersDialog?.close();
  }
</script>

<div class="catalog">
  <div class="toolbar">
    <input
      class="search"
      type="search"
      bind:value={query}
      placeholder={$t('line.skills.search')}
      aria-label={$t('line.skills.search')}
    />
    <button type="button" class="secondary" onclick={() => (addingFamily = true)}
      >+ {$t('line.skills.newFamilyShort')}</button
    >
    <button
      type="button"
      class="secondary"
      onclick={(e) => {
        levelsButton = e.currentTarget;
        error = '';
        levelsDialog?.showModal();
      }}>{$t('line.skills.levels.edit')}</button
    >
  </div>

  <p class="hint">
    {#if xLevels.length > 0}
      {$t('line.skills.levels')}: {xLevels.map((l) => l.name).join(' → ')}
    {:else}
      {$t('line.skills.levels.none')}
    {/if}
  </p>

  {#if addingFamily}
    <form class="inline-add" onsubmit={onAddFamily}>
      <input
        type="text"
        bind:value={newFamily}
        aria-label={$t('line.skills.newFamily')}
        placeholder={$t('line.skills.newFamily')}
        {@attach focusOnMount}
        onkeydown={(e) => e.key === 'Escape' && ((addingFamily = false), (newFamily = ''))}
      />
      <button type="submit" class="primary">{$t('line.skills.addFamily')}</button>
      <button type="button" onclick={() => ((addingFamily = false), (newFamily = ''))}
        >{$t('dialog.cancel')}</button
      >
    </form>
  {/if}

  {#if error}
    <p class="field-error" role="alert">{$t(error, { path: $t('line.skills.name') })}</p>
  {/if}

  {#if families.length === 0}
    <p class="hint">{$t('line.skills.noFamilies')}</p>
  {/if}

  {#each families as f (f.id)}
    {@const skills = shown(f.id, f.name)}
    {#if needle === '' || skills.length > 0}
      <section class="family" aria-labelledby="{uid}-{f.id}">
        <div class="head">
          {#if editing === `f:${f.id}`}
            <input
              class="rename title"
              type="text"
              value={f.name}
              aria-label={$t('line.skills.familyName.of', { family: f.name })}
              {@attach focusOnMount}
              onkeydown={(e) => renameKey(e)}
              onblur={(e) => renameCommit(e, (w, v) => renameSkillFamily(w, f.id, v))}
            />
            <h3 id="{uid}-{f.id}" class="sr-only">{f.name}</h3>
          {:else}
            <h3 id="{uid}-{f.id}">{f.name}</h3>
          {/if}
          <span class="count"
            >{$t(skills.length === 1 ? 'line.skills.count.one' : 'line.skills.count.other', {
              n: skills.length,
            })}</span
          >
          <RowMenu
            label={$t('line.skills.actions', { name: f.name })}
            items={[
              { label: $t('line.skills.renameShort'), run: () => (editing = `f:${f.id}`) },
              {
                label: $t('line.skills.deleteFamily'),
                danger: true,
                run: () => (deletingFamily = f.id),
              },
            ]}
          />
        </div>
        {#if skills.length === 0}
          <p class="hint">{$t('line.skills.empty')}</p>
        {:else}
          <ul class="skills">
            {#each skills as s (s.id)}
              {@const n = figures.get(s.id)}
              {@const spread = xLevels.length > 0 ? spreadText(s.id) : ''}
              <li>
                <div class="main">
                  {#if editing === s.id}
                    <input
                      class="rename"
                      type="text"
                      value={s.name}
                      aria-label={$t('line.skills.rename', { skill: s.name })}
                      {@attach focusOnMount}
                      onkeydown={(e) => renameKey(e)}
                      onblur={(e) => renameCommit(e, (w, v) => renameSkill(w, s.id, v))}
                    />
                  {:else}
                    <span class="name">{s.name}</span>
                  {/if}
                  <span class="meta">
                    <button
                      type="button"
                      class="link"
                      aria-label={$t('line.skills.holders', { skill: s.name })}
                      onclick={(e) => openHolders(s.id, e)}>{peopleText(n?.people ?? 0)}</button
                    >
                    {#if n && n.demand > 0}
                      · {$t('line.skills.demandFte', { fte: fte(n.demand) })}{/if}
                    {#if spread}· {spread}{/if}
                  </span>
                </div>
                {#if n && n.demand > n.supply}
                  <span class="short"
                    >{$t('line.skills.short', { fte: fte(n.demand - n.supply) })}</span
                  >
                {/if}
                <RowMenu
                  label={$t('line.skills.actions', { name: s.name })}
                  items={[
                    { label: $t('line.skills.renameShort'), run: () => (editing = s.id) },
                    ...(allSkills.length > 1
                      ? [{ label: $t('line.skills.mergeMenu'), run: () => openMerge(s.id) }]
                      : []),
                    {
                      label: $t('line.skills.deleteShort'),
                      danger: true,
                      run: () => (deleting = s.id),
                    },
                  ]}
                />
              </li>
            {/each}
          </ul>
        {/if}
        {#if addingIn === f.id}
          <form class="inline-add" onsubmit={(e) => onAddSkill(f.id, e)}>
            <input
              type="text"
              bind:value={newSkill[f.id]}
              aria-label={$t('line.skills.newIn', { family: f.name })}
              placeholder={$t('line.skills.newIn', { family: f.name })}
              {@attach focusOnMount}
              onkeydown={(e) => e.key === 'Escape' && (addingIn = null)}
            />
            <button type="submit" class="primary">{$t('line.skills.addSkill')}</button>
            <button type="button" onclick={() => (addingIn = null)}>{$t('dialog.cancel')}</button>
          </form>
        {:else}
          <button
            type="button"
            class="link add"
            aria-label={$t('line.skills.newIn', { family: f.name })}
            onclick={() => (addingIn = f.id)}>+ {$t('line.skills.addSkillShort')}</button
          >
        {/if}
      </section>
    {/if}
  {/each}
</div>

<dialog
  bind:this={levelsDialog}
  aria-labelledby="{uid}-levels"
  onclose={() => levelsButton?.focus()}
>
  <h2 id="{uid}-levels">{$t('line.skills.levels')}</h2>
  <p class="hint">{$t('line.skills.levels.hint')}</p>
  {#if xLevels.length > 0}
    <ol class="levels">
      {#each xLevels as l, i (l.id)}
        <li>
          <input
            type="text"
            value={l.name}
            aria-label={$t('line.skills.levels.rename', { stage: l.name })}
            onchange={(e) => {
              const value = (e.currentTarget as HTMLInputElement).value;
              apply((w) => renameExperienceLevel(w, l.id, value));
            }}
          />
          <button
            type="button"
            class="secondary icon"
            disabled={i === 0}
            aria-label={$t('line.skills.levels.up', { stage: l.name })}
            onclick={() => apply((w) => ({ ok: true, value: moveExperienceLevel(w, l.id, -1) }))}
            >↑</button
          >
          <button
            type="button"
            class="secondary icon"
            disabled={i === xLevels.length - 1}
            aria-label={$t('line.skills.levels.down', { stage: l.name })}
            onclick={() => apply((w) => ({ ok: true, value: moveExperienceLevel(w, l.id, 1) }))}
            >↓</button
          >
          <button
            type="button"
            class="secondary icon danger"
            aria-label={$t('line.skills.levels.delete', { stage: l.name })}
            onclick={() => (deletingLevel = l.id)}>✕</button
          >
        </li>
      {/each}
    </ol>
  {/if}
  <form class="inline-add" onsubmit={onAddLevel}>
    <input
      type="text"
      bind:value={newLevel}
      aria-label={$t('line.skills.levels.new')}
      placeholder={$t('line.skills.levels.new')}
    />
    <button type="submit" class="secondary">{$t('line.skills.levels.add')}</button>
  </form>
  {#if error}
    <p class="field-error" role="alert">{$t(error, { path: $t('line.skills.name') })}</p>
  {/if}
  <div class="actions">
    <button type="button" class="primary" onclick={() => levelsDialog?.close()}
      >{$t('line.skills.done')}</button
    >
  </div>
</dialog>

<dialog bind:this={mergeDialog} aria-labelledby="{uid}-merge">
  <h2 id="{uid}-merge">{$t('line.skills.merge.pick', { skill: nameOf(mergeFrom) })}</h2>
  <div class="field">
    <label for="{uid}-merge-into">{$t('line.skills.mergeInto')}</label>
    <select id="{uid}-merge-into" bind:value={mergeInto}>
      <option value=""></option>
      {#each families as f (f.id)}
        <optgroup label={f.name}>
          {#each allSkills.filter((s) => s.familyId === f.id && s.id !== mergeFrom) as s (s.id)}
            <option value={s.id}>{s.name}</option>
          {/each}
        </optgroup>
      {/each}
    </select>
  </div>
  <div class="actions">
    <button type="button" onclick={() => mergeDialog?.close()}>{$t('dialog.cancel')}</button>
    <button
      type="button"
      class="primary"
      disabled={!mergeInto}
      onclick={() => {
        mergeDialog?.close();
        merging = true;
      }}>{$t('line.skills.mergeShort')}</button
    >
  </div>
</dialog>

<dialog
  bind:this={holdersDialog}
  aria-labelledby="{uid}-holders-title"
  onclose={() => holdersButton?.focus()}
>
  <h2 id="{uid}-holders-title">{$t('line.skills.holders', { skill: nameOf(holdersOf) })}</h2>
  <p class="hint">{$t('line.skills.holders.hint', { n: picked.size })}</p>
  <div class="field">
    <label for="{uid}-holder-search">{$t('line.skills.holders.search')}</label>
    <input id="{uid}-holder-search" type="search" bind:value={holderQuery} />
  </div>
  <div class="row picks">
    <button type="button" class="secondary" onclick={() => pickShown(true)}
      >{$t('line.skills.holders.all')}</button
    >
    <button type="button" class="secondary" onclick={() => pickShown(false)}
      >{$t('line.skills.holders.none')}</button
    >
    {#if xLevels.length > 0}
      <div class="field">
        <label for="{uid}-level-all">{$t('line.skills.holders.levelAll')}</label>
        <select id="{uid}-level-all" value="keep" onchange={levelAll} disabled={picked.size === 0}>
          <option value="keep">{$t('line.skills.holders.keep')}</option>
          <option value="">{$t('line.skill.noLevel')}</option>
          {#each xLevels as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
        </select>
      </div>
    {/if}
  </div>
  <ul class="people">
    {#each shownPeople as p (p.id)}
      <li>
        <label
          ><input
            type="checkbox"
            checked={picked.has(p.id)}
            onchange={(e) => {
              if ((e.currentTarget as HTMLInputElement).checked) picked.add(p.id);
              else picked.delete(p.id);
            }}
          />
          {p.name}</label
        >
        {#if xLevels.length > 0 && picked.has(p.id)}
          <select
            aria-label={$t('line.skills.holders.level', { name: p.name })}
            value={levelOf.get(p.id) ?? ''}
            onchange={(e) => levelOf.set(p.id, (e.currentTarget as HTMLSelectElement).value)}
          >
            <option value="">{$t('line.skill.noLevel')}</option>
            {#each xLevels as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
          </select>
        {/if}
      </li>
    {/each}
  </ul>
  <div class="actions">
    <button type="button" onclick={() => holdersDialog?.close()}>{$t('dialog.cancel')}</button>
    <button type="button" class="primary" onclick={saveHolders}>{$t('dialog.save')}</button>
  </div>
</dialog>

<ConfirmDialog
  open={merging}
  title={$t('line.skills.merge.title', { from: nameOf(mergeFrom), into: nameOf(mergeInto) })}
  message={merging ? $t('line.skills.merge.message', { usage: usageText(mergeFrom) }) : ''}
  confirmLabel={$t('line.skills.mergeShort')}
  discard={false}
  onchoose={onConfirmMerge}
/>

<ConfirmDialog
  open={deleting !== null}
  title={$t('line.skills.delete.title', { skill: deleting ? nameOf(deleting) : '' })}
  message={deleting ? $t('line.skills.delete.message', { usage: usageText(deleting) }) : ''}
  confirmLabel={$t('line.skills.deleteShort')}
  discard={false}
  onchoose={onConfirmDelete}
/>

<ConfirmDialog
  open={deletingLevel !== null}
  title={$t('line.skills.levels.delete.title', { stage: levelName(deletingLevel) })}
  message={deletingLevel ? levelMessage(deletingLevel) : ''}
  confirmLabel={$t('line.skills.deleteShort')}
  discard={false}
  onchoose={onConfirmLevel}
/>

<ConfirmDialog
  open={deletingFamily !== null}
  title={$t('line.skills.deleteFamily.title', { family: familyName(deletingFamily) })}
  message={deletingFamily ? familyMessage(deletingFamily) : ''}
  confirmLabel={$t('line.skills.deleteFamily')}
  discard={false}
  onchoose={onConfirmFamily}
/>

<style>
  .catalog {
    display: flex;
    flex-direction: column;
    gap: var(--space);
    max-width: 60rem;
  }
  .hint {
    margin: 0;
    font-size: 0.875rem;
    color: var(--text-muted);
  }
  .toolbar,
  .inline-add {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .search,
  .inline-add input {
    flex: 1 1 14rem;
    min-width: 0;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }
  .family {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0.5rem var(--space) 0.75rem;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 44px;
  }
  .head h3 {
    margin: 0;
    font-size: 1.0625rem;
    font-weight: 600;
  }
  .count {
    flex: 1 1 auto;
    font-size: 0.85rem;
    color: var(--text-muted);
  }
  .rename {
    flex: 1 1 12rem;
    min-width: 0;
  }
  .rename.title {
    flex: 0 1 20rem;
    font-weight: 600;
  }
  .skills,
  .levels,
  .people {
    list-style: none;
    margin: 0.25rem 0 0;
    padding: 0;
  }
  .skills li {
    display: flex;
    align-items: center;
    gap: 0.25rem 0.75rem;
    min-height: 44px;
    padding: 0.35rem 0;
    border-top: 1px solid var(--border);
  }
  .main {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.1rem 1rem;
  }
  .name {
    flex: 1 1 12rem;
    font-weight: 500;
    overflow-wrap: anywhere;
  }
  .meta {
    font-size: 0.85rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }
  :global(#app) .catalog button.link {
    min-height: 0;
    padding: 0;
    border: 0;
    background: none;
    box-shadow: none;
    color: var(--accent-text);
    font: inherit;
    cursor: pointer;
  }
  :global(#app) .catalog button.link:hover {
    text-decoration: underline;
  }
  :global(#app) .catalog button.link.add {
    min-height: 44px;
    margin-top: 0.15rem;
    font-size: 0.9rem;
    font-weight: 500;
  }
  .short {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--danger);
    white-space: nowrap;
  }
  .levels li {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.25rem 0;
  }
  .levels input {
    flex: 1 1 auto;
    min-width: 0;
  }
  .icon {
    min-width: 44px;
  }
  dialog button.danger {
    color: var(--danger);
  }
  .inline-add {
    margin: 0.5rem 0 0;
  }
  .people li {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    justify-content: space-between;
  }
  .people select {
    flex: 0 1 10rem;
    min-width: 0;
  }
  dialog {
    width: min(32rem, calc(100vw - 2 * var(--space)));
    margin: auto;
    box-sizing: border-box;
    padding: calc(var(--space) * 1.5);
    background: var(--bg);
    color: var(--text);
    border: 2px solid var(--border);
    border-radius: var(--radius);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.5);
  }
  dialog h2 {
    margin-top: 0;
    font-size: 1.25rem;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.5rem 0.75rem;
  }
  .picks {
    margin-top: 0.5rem;
  }
  .people {
    max-height: 18rem;
    overflow-y: auto;
  }
  dialog .hint {
    margin-bottom: 0.75rem;
  }
  .people label {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 44px;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: var(--space);
  }
</style>
