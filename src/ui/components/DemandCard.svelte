<script lang="ts">
  import {
    addDemand,
    defaultDemandRole,
    demandRows,
    minCommitment,
    productMeetings,
    skillChoices,
    updateDemand,
  } from '../../core/demand';
  import { removeDemand, unassign } from '../../core/line';
  import type { Demand, Team } from '../../core/model';
  import { formatNumber, formatPercent, formatPeriod, locale, translate as t } from '../../i18n';
  import { ended } from '../../core/period';
  import { tick, untrack } from 'svelte';
  import { Problems } from '../state/problems.svelte';
  import { workspace } from '../state/workspace';
  import ConfirmDialog, { type Choice } from './ConfirmDialog.svelte';
  import FieldError from './FieldError.svelte';
  import AssignDialog from './AssignDialog.svelte';
  import PeriodDialog from './PeriodDialog.svelte';
  import ImpactTag from './ImpactTag.svelte';
  import { presenting } from '../state/present';

  /**
   * A product's demand (#318): skills (or roles) with FTE, what the line has committed and who,
   * the Mindestzusage of the role and the meetings behind it ("Termine pro Person").
   */
  let { team }: { team: Team } = $props();

  const uid = $props.id();
  const problems = new Problems(uid);
  const { commit, fail, clear, describe, invalid } = problems;
  const epoch = $derived(problems.epoch);

  const ws = $derived($workspace);
  const rows = $derived(demandRows(ws, team));
  const choices = $derived(skillChoices(ws, team.id));
  const area = $derived(ws.areas.find((a) => a.teamIds.includes(team.id)));
  const ownFamily = $derived(ws.skillFamilies?.find((f) => f.id === area?.skillFamilyId));
  const defaultRole = $derived(defaultDemandRole(ws, team));
  const roleName = (id: string) => ws.roles.find((r) => r.id === id)?.name ?? id;
  const skillName = (id: string) => ws.skills?.find((s) => s.id === id)?.name ?? id;
  const personName = (id: string) => ws.people.find((p) => p.id === id)?.name ?? id;
  const fte = (n: number) => formatNumber($locale, n, 1);
  const hours = (n: number) =>
    new Intl.NumberFormat($locale, { maximumFractionDigits: 1 }).format(n);
  const label = (d: Demand) => (d.skillId ? skillName(d.skillId) : roleName(d.roleId));

  const total = $derived(rows.reduce((s, r) => s + r.demand.fte, 0));
  const committed = $derived(rows.reduce((s, r) => s + r.committed, 0));

  /** At least 0.1 FTE: less shows as "0,0 FTE". */
  const validFte = (n: number | null): n is number => n !== null && Number.isFinite(n) && n >= 0.1;

  let root: HTMLElement | undefined = $state();
  async function focusSoon(selector: string) {
    await tick();
    root?.querySelector<HTMLElement>(selector)?.focus();
  }

  // ---------- the add form ----------

  /** '' is "without a skill, only a role". */
  let addSkill = $state<string | null>(null);
  /** A new demand starts at 1 FTE, a real value (a placeholder "1" read as one but left the field empty). */
  let addFte = $state<number | null>(1);
  let addRole = $state('');
  /** The optional period (#563); '' is an open end. */
  let addFrom = $state('');
  let addTo = $state('');
  /** The period as a patch: a missing end is undefined. */
  const periodOf = (from: string, to: string) => ({
    from: from === '' ? undefined : from,
    to: to === '' ? undefined : to,
  });
  const badOrder = (from: string, to: string) => from !== '' && to !== '' && to < from;
  // A skill removed meanwhile (undo, another view) falls back to the first one.
  const skillChoice = $derived(
    addSkill !== null && (addSkill === '' || ws.skills?.some((s) => s.id === addSkill))
      ? addSkill
      : (choices.own[0]?.id ?? choices.other[0]?.id ?? ''),
  );
  const roleOnly = $derived(skillChoice === '');
  const roleChoice = $derived(
    roleOnly && ws.roles.some((r) => r.id === addRole) ? addRole : (defaultRole ?? ''),
  );

  function add(event: Event) {
    event.preventDefault();
    if (roleChoice === '') return fail('add', 'error.required', $t('demand.role'));
    if (!validFte(addFte)) return fail('add', 'error.number.invalid', $t('demand.fte'));
    if (badOrder(addFrom, addTo)) return fail('add', 'error.period.order', $t('demand.to'));
    const data: Omit<Demand, 'id'> = { fte: addFte, roleId: roleChoice };
    if (addFrom !== '') data.from = addFrom;
    if (addTo !== '') data.to = addTo;
    if (!roleOnly) data.skillId = skillChoice;
    const done = commit('add', $t('demand.fte'), (w) => {
      const r = addDemand(w, team.id, data);
      return r.ok ? { ok: true, value: r.value[0] } : r;
    });
    if (done) {
      addFte = 1;
      addFrom = addTo = '';
    }
  }

  // ---------- editing a row ----------

  let editing = $state<{
    id: string;
    skillId: string;
    fte: number | null;
    roleId: string;
    from: string;
    to: string;
  } | null>(null);
  function edit(d: Demand) {
    clear('edit');
    editing = {
      id: d.id,
      skillId: d.skillId ?? '',
      fte: d.fte,
      roleId: d.roleId,
      from: d.from ?? '',
      to: d.to ?? '',
    };
    void focusSoon(`#${CSS.escape(uid)}-e-skill`);
  }
  function save(event: Event) {
    event.preventDefault();
    const e = editing;
    if (!e) return;
    const n = e.fte;
    if (!validFte(n)) return fail('edit', 'error.number.invalid', $t('demand.fte'));
    if (badOrder(e.from, e.to)) return fail('edit', 'error.period.order', $t('demand.to'));
    const done = commit('edit', $t('demand.role'), (w) =>
      updateDemand(w, team.id, e.id, {
        fte: n,
        roleId: e.roleId,
        skillId: e.skillId === '' ? undefined : e.skillId,
        ...periodOf(e.from, e.to),
      }),
    );
    if (done) stopEditing();
  }
  function stopEditing() {
    const id = editing?.id;
    editing = null;
    clear('edit');
    if (id) void focusSoon(`[data-demand="${CSS.escape(id)}"] [data-edit]`);
  }

  /** A staffed demand is deleted only after a yes: its people leave the product. */
  let deleting = $state<{ demand: Demand; people: number } | null>(null);
  function askDelete(d: Demand, people: number) {
    if (people > 0) deleting = { demand: d, people };
    else remove(d.id);
  }
  function onDeleteChoice(choice: Choice) {
    const pending = deleting;
    deleting = null;
    if (choice === 'save' && pending) remove(pending.demand.id);
  }
  function remove(id: string) {
    if (commit('row', '', (w) => ({ ok: true, value: removeDemand(w, team.id, id) })))
      void focusSoon(`#${CSS.escape(uid)}-skill`);
  }

  // Another team, undo or a change elsewhere: drafts and an open row editor start afresh (demand
  // ids repeat across teams).
  $effect(() => {
    void problems.epoch;
    untrack(() => {
      editing = null;
      deleting = null;
      addSkill = null;
      addRole = '';
      addFte = 1;
      addFrom = addTo = '';
    });
  });

  // ---------- Mindestzusage and the meetings behind it ----------

  /** The role in focus: the one the add form would staff. */
  const focusRole = $derived(roleChoice);
  const min = $derived(focusRole ? minCommitment(ws, team, focusRole) : undefined);
  const meetings = $derived(focusRole ? productMeetings(ws, team, focusRole) : []);
  const unitName = (id: string) =>
    id === team.id ? '' : (ws.areas.find((a) => a.id === id)?.name ?? '');
  const meetingSum = $derived(meetings.reduce((s, m) => s + m.hours, 0));
  const maxShare = $derived(formatPercent($locale, ws.settings.thresholds.maxFte));

  let whyOpen = $state(false);

  // ---------- staffing a person on a demand (#320) ----------

  let staffingId = $state<string | null>(null);
  /** Read from the team each time: an undo or edit can change or remove the demand meanwhile. */
  const staffing = $derived(team.demands?.find((d) => d.id === staffingId) ?? null);
  // Presenting hides the dialog; it does not come back afterwards.
  $effect(() => {
    if ($presenting) untrack(() => (staffingId = null));
  });
  // ---------- the period of an existing assignment (#581) ----------

  let periodFor = $state<{ id: string; demandId: string } | null>(null);
  /** Read from the workspace each time: an undo can remove the assignment meanwhile. */
  const editingPeriod = $derived.by(() => {
    const a = ws.assignments?.find((x) => x.id === periodFor?.id);
    const d = team.demands?.find((x) => x.id === periodFor?.demandId);
    return a && d ? { a, d } : null;
  });
  $effect(() => {
    if ($presenting) untrack(() => (periodFor = null));
  });
  let periodDone = $state.raw<{ text: string; after: unknown } | null>(null);
  let periodUndone = $state(false);
  let periodUndo: HTMLButtonElement | undefined = $state();
  function closePeriod(saved: boolean) {
    const a = editingPeriod?.a;
    periodFor = null;
    const now = $workspace.assignments?.find((x) => x.id === a?.id);
    if (saved && now) {
      periodUndone = false;
      periodDone = {
        text: $t('assign.editPeriod.done', {
          name: personName(now.personId),
          fte: fte(now.fte),
          period: formatPeriod($locale, now),
        }),
        after: $workspace,
      };
      void tick().then(() => periodUndo?.focus());
    } else if (a) void focusSoon(`[data-who="${CSS.escape(a.personId)}"] [data-edit-period]`);
  }
  /** Removing a person from a demand (#601) asks first, then offers undo in the same toast. */
  let removing = $state<{ id: string; personId: string } | null>(null);
  function askRemove() {
    const a = editingPeriod?.a;
    periodFor = null;
    if (a) removing = { id: a.id, personId: a.personId };
  }
  function onRemoveChoice(choice: Choice) {
    const pending = removing;
    removing = null;
    if (!pending) return;
    if (choice !== 'save') {
      void focusSoon(`[data-who="${CSS.escape(pending.personId)}"] [data-edit-period]`);
      return;
    }
    if (commit('row', '', (w) => ({ ok: true, value: unassign(w, pending.id) }))) {
      periodUndone = false;
      periodDone = {
        text: $t('assign.remove.done', { name: personName(pending.personId) }),
        after: $workspace,
      };
      void tick().then(() => periodUndo?.focus());
    }
  }
  function undoPeriod() {
    if (!periodDone || $workspace !== periodDone.after) return;
    workspace.undo();
    periodDone = null;
    periodUndone = true;
  }

  function closeStaffing() {
    const id = staffingId;
    staffingId = null;
    if (id) void focusSoon(`[data-demand="${CSS.escape(id)}"] [data-assign]`);
  }
</script>

{#snippet skillOptions(selected: string)}
  {#if choices.own.length > 0}
    <optgroup label={$t('demand.skills.own', { family: ownFamily?.name ?? '' })}>
      {#each choices.own as s (s.id)}
        <option value={s.id} selected={s.id === selected}>{s.name}</option>
      {/each}
    </optgroup>
    {#if choices.other.length > 0}
      <optgroup label={$t('demand.skills.other')}>
        {#each choices.other as s (s.id)}
          <option value={s.id} selected={s.id === selected}>{s.name}</option>
        {/each}
      </optgroup>
    {/if}
  {:else}
    {#each choices.other as s (s.id)}
      <option value={s.id} selected={s.id === selected}>{s.name}</option>
    {/each}
  {/if}
  <option value="" selected={selected === ''}>{$t('demand.skill.none')}</option>
{/snippet}

{#snippet periodFields(
  id: string,
  from: string,
  to: string,
  set: (from: string, to: string) => void,
)}
  <div class="field date-field">
    <label for="{id}-from">{$t('demand.from')}</label>
    <input
      id="{id}-from"
      type="date"
      value={from}
      oninput={(e) => set(e.currentTarget.value, to)}
    />
  </div>
  <div class="field date-field">
    <label for="{id}-to">{$t('demand.to')}</label>
    <input id="{id}-to" type="date" value={to} oninput={(e) => set(from, e.currentTarget.value)} />
  </div>
{/snippet}

{#snippet roleOptions(selected: string)}
  {#each ws.roles as r (r.id)}
    <option value={r.id} selected={r.id === selected}>{r.name}</option>
  {/each}
{/snippet}

<section class="card demand" aria-labelledby="{uid}-h" data-demand-card bind:this={root}>
  <div class="head">
    <h3 id="{uid}-h">{$t('demand.heading')}</h3>
    {#if rows.length > 0}
      <p class="sum" data-demand-sum>
        {$t('demand.summary', { committed: fte(committed), total: fte(total) })}
      </p>
    {/if}
  </div>

  {#key epoch}
    {#if rows.length === 0}
      <p class="empty">{$t('demand.empty', { team: team.name })}</p>
    {:else}
      <div class="heads" aria-hidden="true">
        <span>{$t('demand.col.skill')}</span><span class="num">{$t('demand.col.fte')}</span><span
          class="num">{$t('demand.col.committed')}</span
        ><span>{$t('demand.col.who')}</span>
      </div>
      <ul class="rows" aria-label={$t('demand.caption', { team: team.name })}>
        {#each rows as row (row.demand.id)}
          {@const d = row.demand}
          {@const name = label(d)}
          <li data-demand={d.id} class:ended={ended(d)} data-ended={ended(d) || undefined}>
            {#if editing?.id === d.id}
              <form class="row edit" onsubmit={save} data-no-present>
                <div class="field grow">
                  <label for="{uid}-e-skill">{$t('demand.skill')}</label>
                  <select
                    id="{uid}-e-skill"
                    onchange={(e) => (editing!.skillId = e.currentTarget.value)}
                  >
                    {@render skillOptions(editing.skillId)}
                  </select>
                </div>
                <div class="field fte-field">
                  <label for="{uid}-e-fte">{$t('demand.fte')}</label>
                  <input
                    id="{uid}-e-fte"
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={editing.fte ?? ''}
                    aria-invalid={invalid('edit')}
                    aria-describedby={describe('edit')}
                    oninput={(e) => {
                      const v = e.currentTarget.value;
                      editing!.fte = v.trim() === '' ? null : Number(v);
                    }}
                  />
                </div>
                <div class="field grow">
                  <label for="{uid}-e-role">{$t('demand.role')}</label>
                  <select
                    id="{uid}-e-role"
                    onchange={(e) => (editing!.roleId = e.currentTarget.value)}
                  >
                    {@render roleOptions(editing.roleId)}
                  </select>
                </div>
                {@render periodFields(`${uid}-e`, editing.from, editing.to, (from, to) => {
                  editing!.from = from;
                  editing!.to = to;
                })}
                <div class="actions">
                  <button type="button" onclick={stopEditing}>{$t('dialog.cancel')}</button>
                  <button type="submit" class="primary">{$t('demand.save')}</button>
                </div>
                <FieldError {problems} id="edit" />
              </form>
            {:else}
              <span class="what">
                {#if d.skillId}
                  <span class="skill">{name}</span>
                {:else}
                  <span class="skill role-only">{name}</span>
                  <small>{$t('demand.roleOnly')}</small>
                {/if}
                {#if d.from !== undefined || d.to !== undefined}
                  <small data-demand-period
                    >{ended(d)
                      ? $t('demand.period.ended', { period: formatPeriod($locale, d) })
                      : formatPeriod($locale, d)}</small
                  >
                {/if}
                {#if d.skillId}
                  <small data-demand-role>{$t('demand.asRole', { role: roleName(d.roleId) })}</small
                  >
                  <small class="fits" class:none={row.fits.length === 0} data-demand-fits
                    >{$t(
                      row.fits.length === 0
                        ? 'demand.fits.none'
                        : row.fits.length === 1
                          ? 'demand.fits.one'
                          : 'demand.fits.other',
                      {
                        n: row.fits.length,
                      },
                    )}</small
                  >
                {/if}
              </span>
              <span class="nums">
                <span class="num fte"
                  ><span class="sr-only">{$t('demand.col.fte')}: </span>{$t('demand.fteValue', {
                    n: fte(d.fte),
                  })}</span
                >
                <span class="num com" class:short={row.committed < d.fte}
                  ><span class="sr-only">{$t('demand.col.committed')}: </span>{$t(
                    'demand.fteValue',
                    {
                      n: fte(row.committed),
                    },
                  )}</span
                >
              </span>
              <span class="who">
                <span class="sr-only">{$t('demand.col.who')}: </span>
                {#if row.who.length === 0}
                  <span class="nobody">{$t('demand.nobody')}</span>
                {:else}
                  <ul class="people">
                    {#each row.who as w (w.personId)}
                      {@const a = ws.assignments?.find(
                        (x) =>
                          x.teamId === team.id && x.demandId === d.id && x.personId === w.personId,
                      )}
                      <li data-who={w.personId}>
                        {$t('demand.person', { name: personName(w.personId), n: fte(w.fte) })}
                        <ImpactTag
                          {ws}
                          teamId={team.id}
                          personId={w.personId}
                          roleId={d.roleId}
                          short
                        />
                        {#if w.from !== undefined || w.to !== undefined}
                          <small data-who-period>{formatPeriod($locale, w)}</small>
                        {/if}
                        {#if a}
                          <button
                            type="button"
                            class="link"
                            data-edit-period
                            data-no-present
                            aria-label={$t('assign.editPeriod.for', {
                              name: personName(w.personId),
                            })}
                            onclick={() => (periodFor = { id: a.id, demandId: d.id })}
                            >{$t('assign.editPeriod')}</button
                          >
                        {/if}
                      </li>
                    {/each}
                  </ul>
                {/if}
                <button
                  type="button"
                  class="staff"
                  data-assign
                  data-no-present
                  aria-label={$t('assign.startFor', { name })}
                  onclick={() => (staffingId = d.id)}>{$t('assign.start')}</button
                >
              </span>
              <span class="tools" data-no-present>
                <button
                  type="button"
                  class="icon-button"
                  data-edit
                  aria-label={$t('demand.edit', { name })}
                  onclick={() => edit(d)}
                  ><svg viewBox="0 0 24 24" aria-hidden="true"
                    ><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" /></svg
                  ></button
                >
                <button
                  type="button"
                  class="icon-button"
                  aria-label={$t('demand.delete', { name })}
                  aria-describedby={describe('row')}
                  onclick={() => askDelete(d, row.who.length)}
                  ><svg viewBox="0 0 24 24" aria-hidden="true"
                    ><path d="M6 6l12 12M18 6L6 18" /></svg
                  ></button
                >
              </span>
            {/if}
          </li>
        {/each}
      </ul>
      <FieldError {problems} id="row" />
    {/if}

    {#if ws.roles.length === 0}
      <p class="empty">{$t('team.members.needs')}</p>
    {:else}
      <form class="row add-row" data-no-present onsubmit={add}>
        <div class="field grow">
          <label for="{uid}-skill">{$t('demand.skill')}</label>
          <select id="{uid}-skill" onchange={(e) => (addSkill = e.currentTarget.value)}>
            {@render skillOptions(skillChoice)}
          </select>
        </div>
        {#if roleOnly}
          <div class="field grow">
            <label for="{uid}-role">{$t('demand.role')}</label>
            <select id="{uid}-role" onchange={(e) => (addRole = e.currentTarget.value)}>
              {@render roleOptions(roleChoice)}
            </select>
          </div>
        {/if}
        <div class="field fte-field">
          <label for="{uid}-fte">{$t('demand.fte')}</label>
          <input
            id="{uid}-fte"
            type="number"
            min="0.1"
            step="0.1"
            value={addFte ?? ''}
            aria-invalid={invalid('add')}
            aria-describedby={describe('add')}
            oninput={(e) => {
              const v = e.currentTarget.value;
              addFte = v.trim() === '' ? null : Number(v);
              clear('add');
            }}
          />
        </div>
        {@render periodFields(uid, addFrom, addTo, (from, to) => {
          addFrom = from;
          addTo = to;
          clear('add');
        })}
        <button type="submit" class="primary add" data-demand-add>{$t('demand.add')}</button>
      </form>
      <FieldError {problems} id="add" />
    {/if}
  {/key}

  {#if !roleOnly && defaultRole}
    <p class="hint joins" data-no-present>
      {$t('demand.joins', { role: roleName(defaultRole), team: team.name })}
    </p>
  {/if}
  <button
    type="button"
    class="link"
    data-no-present
    aria-expanded={whyOpen}
    aria-controls="{uid}-why"
    onclick={() => (whyOpen = !whyOpen)}>{$t('demand.why')}</button
  >
  <div class="why" id="{uid}-why" hidden={!whyOpen} data-no-present>
    <div>
      <h4>{$t('demand.why.role')}</h4>
      <p>{$t('demand.why.role.text')}</p>
    </div>
    <div>
      <h4>{$t('demand.why.skill')}</h4>
      <p>{$t('demand.why.skill.text')}</p>
    </div>
    <p class="note">{$t('demand.why.note')}</p>
  </div>

  {#if min}
    <div class="min" data-min-commitment>
      <svg viewBox="0 0 24 24" aria-hidden="true"
        ><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01" /></svg
      >
      <p>
        <strong
          >{$t('demand.min', {
            fte: fte(min.fte),
            hours: hours(min.hours),
          })}</strong
        >
        {$t('demand.min.why', { team: team.name, max: maxShare })}
      </p>
    </div>
  {/if}
</section>

<section class="card meetings" aria-labelledby="{uid}-m-h" data-role-meetings>
  <h3 id="{uid}-m-h">{$t('demand.meetings')}</h3>
  {#if focusRole}
    <p class="hint">{$t('demand.meetings.hint', { role: roleName(focusRole), team: team.name })}</p>
    {#if meetings.length === 0}
      <p class="empty">
        {$t('demand.meetings.none', { role: roleName(focusRole), team: team.name })}
      </p>
    {:else}
      <table>
        <caption class="sr-only"
          >{$t('demand.meetings.caption', { role: roleName(focusRole), team: team.name })}</caption
        >
        <thead>
          <tr>
            <th scope="col">{$t('demand.meetings.meeting')}</th>
            <th scope="col" class="num">{$t('demand.meetings.hours')}</th>
          </tr>
        </thead>
        <tbody>
          {#each meetings as m (m.unitId + m.event.id)}
            <tr>
              <th scope="row"
                >{m.event.name}{#if unitName(m.unitId)}<span class="from">
                    · {unitName(m.unitId)}</span
                  >{/if}</th
              >
              <td class="num">{$t('demand.hoursValue', { n: hours(m.hours) })}</td>
            </tr>
          {/each}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{$t('demand.meetings.sum')}</th>
            <td class="num" data-meeting-sum>{$t('demand.hoursValue', { n: hours(meetingSum) })}</td
            >
          </tr>
        </tfoot>
      </table>
    {/if}
  {/if}
</section>

{#if editingPeriod && !$presenting}
  <PeriodDialog
    assignment={editingPeriod.a}
    demand={editingPeriod.d}
    name={personName(editingPeriod.a.personId)}
    onclose={() => closePeriod(false)}
    onsaved={() => closePeriod(true)}
    onremove={askRemove}
  />
{/if}

<div
  class="toast"
  class:show={(periodDone !== null && $workspace === periodDone.after) || periodUndone}
  data-no-present
>
  <span role="status"
    >{periodDone && $workspace === periodDone.after
      ? periodDone.text
      : periodUndone
        ? $t('assign.editPeriod.undone')
        : ''}</span
  >
  {#if periodDone && $workspace === periodDone.after}
    <button type="button" bind:this={periodUndo} onclick={undoPeriod}>{$t('board.undo')}</button>
  {/if}
</div>

{#if staffing && !$presenting}
  <AssignDialog {team} demand={staffing} onclose={closeStaffing} />
{/if}

<ConfirmDialog
  open={removing !== null}
  title={$t('assign.remove.title', { name: removing ? personName(removing.personId) : '' })}
  message={$t('assign.remove.message', { team: team.name })}
  confirmLabel={$t('assign.remove')}
  discard={false}
  onchoose={onRemoveChoice}
/>

<ConfirmDialog
  open={deleting !== null}
  title={$t('demand.delete.title', { name: deleting ? label(deleting.demand) : '' })}
  message={$t(
    deleting?.people === 1 ? 'demand.delete.message.one' : 'demand.delete.message.other',
    {
      n: deleting?.people ?? 0,
      team: team.name,
    },
  )}
  confirmLabel={$t('demand.delete.confirm')}
  discard={false}
  onchoose={onDeleteChoice}
/>

<style>
  .toast:not(.show) {
    display: none;
  }
  .toast {
    position: fixed;
    inset-inline: 0;
    bottom: calc(1rem + env(safe-area-inset-bottom));
    z-index: 20;
    width: fit-content;
    max-width: calc(100vw - 2rem);
    margin-inline: auto;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.9rem;
    padding: 0.6rem 0.75rem 0.6rem 1rem;
    border-radius: var(--radius-lg);
    background: var(--text);
    color: var(--bg);
    box-shadow: var(--shadow-lg);
  }
  :global(#app) .toast button {
    border-color: transparent;
    background: transparent;
    color: var(--bg);
    font-weight: 700;
    text-decoration: underline;
    box-shadow: none;
  }
  :global(#app) .people .link {
    min-height: 2.75rem;
    padding: 0 0.4rem;
    border: 0;
    background: transparent;
    color: var(--accent, var(--text));
    text-decoration: underline;
    box-shadow: none;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.25rem 1rem;
  }
  h3 {
    margin: 0 0 0.35rem;
  }
  .sum {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.9rem;
    font-variant-numeric: tabular-nums;
  }
  .hint,
  .empty {
    margin: 0.5rem 0 1rem;
    color: var(--text-muted);
  }
  .heads,
  .rows > li {
    display: grid;
    grid-template-columns: minmax(7rem, 1.3fr) 4.5rem 4.5rem minmax(6rem, 2fr) auto;
    gap: 0.75rem;
    align-items: center;
  }
  .heads {
    margin-top: 0.5rem;
    padding-bottom: 0.3rem;
    border-bottom: 1px solid var(--border);
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-muted);
  }
  .heads::after {
    content: '';
    width: 5.5rem;
  }
  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .rows > li {
    padding: 0.55rem 0;
    border-bottom: 1px solid var(--border);
  }
  .nums {
    display: contents;
  }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .short {
    color: var(--warn);
    font-weight: 600;
  }
  .what {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.15rem;
    min-width: 0;
  }
  li.ended .num {
    color: var(--text-muted);
  }
  .date-field {
    width: 10rem;
  }
  .what small {
    color: var(--text-muted);
    font-size: 0.8rem;
  }
  .what small.fits {
    color: var(--accent-text);
    font-weight: 600;
  }
  .what small.fits.none {
    color: var(--text-muted);
    font-weight: 400;
  }
  .skill {
    max-width: 100%;
    padding: 0.1rem 0.6rem;
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--accent-text);
    font-size: 0.85rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .skill.role-only {
    background: var(--surface-2);
    color: var(--text);
  }
  .who {
    font-size: 0.9rem;
    min-width: 0;
  }
  .nobody {
    color: var(--text-muted);
  }
  .people {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .people li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 0.5rem;
  }
  .from {
    color: var(--text-muted);
  }
  .people li + li {
    margin-top: 0.3rem;
  }
  :global(#app) .demand button.staff {
    display: block;
    min-height: 2.75rem;
    margin-left: -0.15rem;
    padding: 0 0.15rem;
    border: 0;
    background: none;
    box-shadow: none;
    color: var(--accent-text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .tools {
    display: flex;
    gap: 0.25rem;
  }
  .rows > li:has(form) {
    display: block;
  }
  /* On a phone a row stacks: the skill on top, the numbers and who below it. */
  @media (max-width: 40rem) {
    .heads {
      display: none;
    }
    .rows > li {
      grid-template-columns: 1fr auto;
      grid-template-areas:
        'what tools'
        'nums nums'
        'who who';
      gap: 0.3rem 0.75rem;
    }
    .what {
      grid-area: what;
    }
    .tools {
      grid-area: tools;
    }
    .nums {
      grid-area: nums;
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 1rem;
    }
    .who {
      grid-area: who;
    }
    .rows .num {
      text-align: left;
    }
    .rows .sr-only {
      position: static;
      width: auto;
      height: auto;
      margin: 0;
      clip: auto;
      clip-path: none;
      overflow: visible;
      margin-right: 0.3rem;
      white-space: nowrap;
      color: var(--text-muted);
      font-weight: 400;
    }
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.5rem 0.75rem;
  }
  .add-row {
    margin-top: 1rem;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }
  .grow {
    flex: 1 1 10rem;
    min-width: 0;
  }
  .fte-field {
    width: 6.5rem;
  }
  .actions {
    display: flex;
    gap: 0.5rem;
  }
  .edit :global(.field-error) {
    flex-basis: 100%;
    margin: 0;
  }
  .joins {
    margin: 0.75rem 0 0;
  }
  :global(#app) .demand button.link {
    display: block;
    margin: 0 0 0.5rem -0.15rem;
    min-height: 2.75rem;
    padding: 0 0.15rem;
    border: 0;
    background: none;
    box-shadow: none;
    color: var(--accent-text);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 0.2em;
    cursor: pointer;
  }
  /* One full-width column: side by side the boxes got too narrow to read (#5). */
  .why {
    display: grid;
    gap: 0.75rem;
    max-width: 40rem;
    margin-bottom: 1rem;
  }
  .why[hidden] {
    display: none;
  }
  .why > div {
    padding: 0.75rem 0.9rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .why h4 {
    margin: 0 0 0.3rem;
  }
  .why p {
    margin: 0;
    font-size: 0.9rem;
  }
  .why .note {
    grid-column: 1 / -1;
    color: var(--text-muted);
  }
  .min {
    display: flex;
    gap: 0.6rem;
    padding: 0.75rem 0.9rem;
    border-radius: var(--radius);
    background: var(--accent-soft);
    color: var(--text);
  }
  .min p {
    margin: 0;
  }
  .min svg {
    flex: none;
    margin-top: 0.15rem;
    color: var(--accent-text);
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    padding: 0.45rem 0;
    border-bottom: 1px solid var(--border);
    text-align: left;
    font-weight: 400;
  }
  thead th {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-muted);
  }
  tfoot th,
  tfoot td {
    border-bottom: 0;
    font-weight: 650;
  }
  td.num,
  th.num {
    text-align: right;
  }
  svg {
    width: 1.05rem;
    height: 1.05rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
