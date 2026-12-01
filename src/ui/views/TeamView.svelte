<script lang="ts">
  import { assignmentOf, weeklyLimit } from '../../core/line';
  import ConfirmDialog, { type Choice } from '../components/ConfirmDialog.svelte';
  import { tick } from 'svelte';
  import { contextHintIfAdded, setContextOverride } from '../../core/contextSwitch';
  import { addItem, renameAssumption, updateTeam } from '../../core/edit';
  import {
    areaHours,
    capacity,
    hoursLeft,
    loadPerWeek,
    overbooked,
    personLoad,
    placesOf,
  } from '../../core/load';
  import { record } from '../../core/record';
  import RoleList from '../components/RoleList.svelte';
  import ContextNote from '../components/ContextNote.svelte';
  import { LIMITS } from '../../core/limits';
  import OwnerCard from '../components/OwnerCard.svelte';
  import DemandCard from '../components/DemandCard.svelte';
  import ImpactCheck from '../components/ImpactCheck.svelte';
  import ImpactTag from '../components/ImpactTag.svelte';
  import UnitChip from '../components/UnitChip.svelte';
  import { LINE_ROOT, lineSelection, lineUnitsById, hasLine } from '../../core/model';
  import { openPlace } from '../state/jump';
  import { productMeetings } from '../../core/demand';
  import { hasOwnerRoles } from '../../core/owners';
  import FieldError from '../components/FieldError.svelte';
  import ListEditor from '../components/ListEditor.svelte';
  import { formatNumber, formatPercent, levels, locale, translate as t } from '../../i18n';
  import { initials, inkOn } from '../avatar';
  import { Problems } from '../state/problems.svelte';
  import { activeTeamId, index, workspace } from '../state/workspace';
  import { presenting } from '../state/present';

  const uid = $props.id();

  const team = $derived($workspace.teams.find((x) => x.id === $activeTeamId));
  const personName = $derived(
    (id: string) => $workspace.people.find((p) => p.id === id)?.name ?? id,
  );
  const roleName = $derived((id: string) => $workspace.roles.find((r) => r.id === id)?.name ?? id);
  /** Members come from the line (#397): their line unit links there, while the file has a line. */
  const withLine = $derived(hasLine($workspace));
  const lineUnitOf = $derived.by(() => {
    const units = lineUnitsById($workspace, $levels.org);
    const byPerson = new Map($workspace.people.map((p) => [p.id, p.lineUnitId]));
    return (personId: string) => units.get(byPerson.get(personId) ?? '');
  });

  const problems = new Problems(uid);
  const { commit, fail, clear: clearError, describe } = problems;
  const errors = $derived(problems.errors);
  const epoch = $derived(problems.epoch);

  let root: HTMLElement | undefined;
  async function focusSoon(selector: string) {
    await tick();
    root?.querySelector<HTMLElement>(selector)?.focus();
  }

  // ---------- members ----------

  const people = $derived($workspace.people);
  const roles = $derived($workspace.roles);
  const defaultHours = $derived($workspace.settings.hoursPerWeek);
  // The workspace pools start folded; without roles nobody can be assigned, so they unfold
  // to put the roles list right there.
  let poolOpen = $state(false);
  $effect(() => {
    if (roles.length === 0) poolOpen = true;
  });
  /** The team's members, one entry per person with their roles in member order. */
  const grouped = $derived.by(() => {
    const out: { personId: string; roleIds: string[] }[] = [];
    for (const m of team?.members ?? []) {
      const entry = out.find((x) => x.personId === m.personId);
      if (entry) entry.roleIds.push(m.roleId);
      else out.push({ personId: m.personId, roleIds: [m.roleId] });
    }
    return out;
  });
  const hoursOf = (personId: string): number => capacity($workspace, personId, team?.id);

  let addName = $state('');
  let addRole = $state('');
  let addHours = $state<number | null>(null);
  const roleChoice = $derived(roles.some((r) => r.id === addRole) ? addRole : (roles[0]?.id ?? ''));
  /** People who are not in this team yet, offered while typing a name. */
  const others = $derived(people.filter((p) => !grouped.some((g) => g.personId === p.id)));
  /** A known person typed in the form, not in this team yet. */
  const typed = $derived.by(() => {
    const key = addName.trim().toLowerCase();
    return others.find((p) => p.name.trim().toLowerCase() === key);
  });
  /** The typed person already works in another team or area: their hours left fill the field. */
  const elsewhere = $derived.by(() => {
    const person = typed;
    const places = person ? placesOf($workspace, person.id) : [];
    if (!person || places.length === 0) return null;
    return {
      id: person.id,
      name: person.name,
      places: places.join(', '),
      hours: capacity($workspace, person.id),
      left: hoursLeft($workspace, person.id),
    };
  });

  /** Adding the typed person here would put them in too many teams (#321): a hint, never a stop. */
  const addHint = $derived.by(() => {
    if (!team) return null;
    const key = addName.trim().toLowerCase();
    const person = others.find((p) => p.name.trim().toLowerCase() === key);
    const hint = contextHintIfAdded($workspace, person?.id, team.id);
    return hint && person ? { ...hint, name: person.name } : null;
  });
  let addOverride = $state(false);
  let addReason = $state('');
  // Another person, or one below the threshold, starts without an override and a reason.
  let hintFor: string | undefined;
  $effect(() => {
    const id = addHint?.personId;
    if (id === hintFor) return;
    hintFor = id;
    addOverride = false;
    addReason = '';
  });

  /**
   * What adding them does to their meeting load (#342): their average meeting hours per week and
   * share, measured like the people table, after and, for someone who works elsewhere, before.
   * The hours are those the form would save.
   */
  const before = $derived(
    typed && elsewhere ? personLoad($workspace, loadPerWeek($workspace, $index), typed.id) : null,
  );
  const preview = $derived.by(() => {
    if (!team || !typed || roleChoice === '') return null;
    const h = addHours ?? elsewhere?.left ?? null;
    if (h !== null && (!Number.isFinite(h) || h < 0)) return null;
    const personId = typed.id;
    const next = updateTeam($workspace, team.id, {
      members: [...team.members, { personId, roleId: roleChoice }],
      memberHours: h === null ? team.memberHours : withHours(team.memberHours, personId, h),
    });
    if (!next.ok) return null;
    const inTeam = next.value.teams.find((x) => x.id === team.id)!;
    return {
      name: typed.name,
      personId,
      ws: next.value,
      // The effect check (#320) where the role has meetings in the product.
      check: productMeetings(next.value, inTeam, roleChoice).length > 0,
      after: personLoad(next.value, loadPerWeek(next.value, $index), personId),
    };
  });

  function withHours(hours: Record<string, number>, personId: string, h: number) {
    return Object.assign(record<number>(), hours, { [personId]: h });
  }

  function addMember(event: Event) {
    event.preventDefault();
    if (!team || roleChoice === '') return;
    const name = addName.trim();
    if (name === '') return fail('member-add', 'error.required', $t('team.members.person'));
    // A blank field keeps the person's hours in this team, gives someone from another team the
    // hours they have left, or leaves a new member on the workspace default (no entry).
    const hours = addHours ?? elsewhere?.left ?? null;
    if (hours !== null && (!Number.isFinite(hours) || hours < 0))
      return fail('member-add', 'error.number.invalid', $t('team.members.hours'));
    const { id, members, memberHours } = team;
    // Someone not in this team yet comes first, as in the suggestions and the hint.
    const known =
      others.find((p) => p.name.trim().toLowerCase() === name.toLowerCase()) ??
      people.find((p) => p.name.trim().toLowerCase() === name.toLowerCase());
    if (known && members.some((m) => m.personId === known.id && m.roleId === roleChoice))
      return fail('member-add', 'team.members.duplicate', '');
    const done = commit('member-add', $t('team.members.hours'), (ws) => {
      let next = ws;
      let personId = known?.id;
      if (personId === undefined) [next, personId] = addItem(next, 'people', { name });
      const added = updateTeam(next, id, {
        members: [...members, { personId, roleId: roleChoice }],
        memberHours: hours === null ? memberHours : withHours(memberHours, personId, hours),
      });
      // The override is stored on this new membership, together with it.
      return added.ok && addOverride && addHint?.personId === personId
        ? { ok: true, value: setContextOverride(added.value, id, personId, addReason) }
        : added;
    });
    if (done) {
      addName = '';
      addHours = null;
      addOverride = false;
      addReason = '';
      void focusSoon('[data-member-add]');
    }
  }

  /** A staffed member (#315) is removed only after a yes: it also ends the assignment. */
  let staffedRemove = $state<{ personId: string; roleId: string } | null>(null);
  function askRemoveMember(personId: string, roleId: string) {
    if (team && assignmentOf($workspace, team.id, personId, roleId))
      staffedRemove = { personId, roleId };
    else removeMember(personId, roleId);
  }
  function onStaffedChoice(choice: Choice) {
    const pending = staffedRemove;
    staffedRemove = null;
    if (choice === 'save' && pending) removeMember(pending.personId, pending.roleId);
  }

  function removeMember(personId: string, roleId: string) {
    if (!team) return;
    const { id, members, memberHours } = team;
    clearError('member-add');
    const rest = members.filter((m) => !(m.personId === personId && m.roleId === roleId));
    const hours = Object.assign(record<number>(), memberHours);
    // The person's hours in this team go with their last role.
    if (!rest.some((m) => m.personId === personId)) delete hours[personId];
    const done = commit('member-remove', '', (ws) =>
      updateTeam(ws, id, { members: rest, memberHours: hours }),
    );
    if (done) void focusSoon('[data-member-add]');
  }

  function setHours(personId: string, event: Event) {
    if (!team) return;
    const input = event.currentTarget as HTMLInputElement;
    const n = Number(input.value);
    const label = $t('team.members.hoursOf', { name: personName(personId), team: team.name });
    if (input.value.trim() === '' || !Number.isFinite(n))
      return fail(`hours-${personId}`, 'error.number.invalid', label);
    const { id, memberHours } = team;
    commit(`hours-${personId}`, label, (ws) =>
      updateTeam(ws, id, { memberHours: withHours(memberHours, personId, n) }),
    );
  }

  /**
   * "Alpha 20 h · Beta 18 h · Platform (area) 4 h · Σ 42 h", or that the person is in no team and
   * no area. A person is in an area when they are its member or have hours there (#252).
   */
  function teamsOf(personId: string, inLine = false): string {
    const ws = $workspace;
    const parts = [
      ...ws.teams
        .filter((x) => x.members.some((m) => m.personId === personId))
        .map((x) => ({
          text: (h: string) => $t('team.people.inTeam', { team: x.name, hours: h }),
          h: capacity(ws, personId, x.id),
        })),
      ...ws.areas
        .filter(
          (a) =>
            a.members.some((m) => m.personId === personId) || areaHours(ws, a.id, personId) > 0,
        )
        .map((a) => ({
          text: (h: string) => $t('team.people.inArea', { area: a.name, hours: h }),
          h: areaHours(ws, a.id, personId),
        })),
    ];
    if (parts.length === 0) return inLine ? '' : $t('team.people.noTeam');
    const list = parts.map((x) => x.text(hours(x.h)));
    if (parts.length > 1)
      list.push($t('team.people.sum', { hours: hours(parts.reduce((s, x) => s + x.h, 0)) }));
    return list.join(' · ');
  }
  const hours = (n: number): string =>
    new Intl.NumberFormat($locale, { maximumFractionDigits: 1 }).format(n);
  /** "52 h – more than 40 h a week" when all the person's hours top the weekly hours (#274). */
  const overText = (personId: string): string | null =>
    overbooked($workspace, personId)
      ? $t('team.people.over', {
          hours: hours(capacity($workspace, personId)),
          max: hours(weeklyLimit($workspace, personId)),
        })
      : null;

  function confirmPerson(person: { id: string; name: string }) {
    const count = $workspace.teams.filter((x) =>
      x.members.some((m) => m.personId === person.id),
    ).length;
    if (count === 0) return null;
    return {
      title: $t('settings.people.confirm.title', { name: person.name }),
      message: $t(
        count === 1
          ? 'settings.people.confirm.message.one'
          : 'settings.people.confirm.message.other',
        { name: person.name, count },
      ),
    };
  }

  // ---------- assumptions ----------

  let newKey = $state('');
  let newValue = $state('');

  function parseValue(raw: string): number | null {
    const n = Number(raw);
    return raw.trim() === '' || !Number.isFinite(n) ? null : n;
  }

  function addAssumption(event: Event) {
    event.preventDefault();
    if (!team) return;
    const { id, assumptions } = team;
    const key = newKey.trim();
    if (key === '') return fail('as-add', 'team.assumption.error.empty', $t('team.assumption.new'));
    if (Object.hasOwn(assumptions, key))
      return fail('as-add', 'team.assumption.error.duplicate', '');
    const value = parseValue(newValue);
    if (value === null)
      return fail('as-add', 'error.number.invalid', $t('team.assumption.newValue'));
    if (
      commit('as-add', key, (ws) =>
        updateTeam(ws, id, { assumptions: { ...assumptions, [key]: value } }),
      )
    ) {
      newKey = '';
      newValue = '';
    }
  }

  function revalue(key: string, event: Event) {
    if (!team) return;
    const { id, assumptions } = team;
    const value = parseValue((event.currentTarget as HTMLInputElement).value);
    if (value === null)
      return fail(`as-${key}`, 'error.number.invalid', $t('team.assumption.value'));
    commit(`as-${key}`, key, (ws) =>
      updateTeam(ws, id, { assumptions: { ...assumptions, [key]: value } }),
    );
  }

  async function rekey(key: string, event: Event) {
    if (!team) return;
    const teamId = team.id;
    const next = (event.currentTarget as HTMLInputElement).value.trim();
    if (next === '')
      return fail(`as-${key}`, 'team.assumption.error.empty', $t('team.assumption.key'));
    if (next === key) return;
    if (Object.hasOwn(team.assumptions, next))
      return fail(`as-${key}`, 'team.assumption.error.duplicate', '');
    if (
      commit(`as-${key}`, $t('team.assumption.key'), (ws) =>
        renameAssumption(ws, teamId, key, next),
      )
    )
      await focusSoon(`[data-as-key="${CSS.escape(next)}"]`);
  }

  function removeAssumption(key: string) {
    if (!team) return;
    const { id, assumptions } = team;
    const rest = { ...assumptions };
    delete rest[key];
    const done = commit(`as-${key}`, key, (ws) => updateTeam(ws, id, { assumptions: rest }));
    if (done) void focusSoon('[data-as-add]');
  }

  // ---------- presentation ----------

  /** A member's initials take the colour of the role. */
  const roleColour = (id: string) => roles.find((r) => r.id === id)?.colour ?? '#64748b';
</script>

{#snippet err(id: string)}
  <FieldError {problems} {id} />
{/snippet}

{#snippet info()}
  <div class="info" data-no-present>
    <svg viewBox="0 0 24 24" aria-hidden="true"
      ><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01" /></svg
    >
    <p>{$t('team.help', { team: team?.name ?? '' })}</p>
  </div>
{/snippet}

{#snippet cross()}
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
{/snippet}

{#snippet plus()}
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
{/snippet}

<div class="stack team" bind:this={root}>
  {#if !team}
    <div class="card">
      <p class="empty">{$t('team.view.none')}</p>
    </div>
  {:else}
    <!-- Members first, then the people and roles they are made of, then the assumptions. -->
    <div class="cards">
      {#if hasOwnerRoles($workspace)}
        <!-- The product's owner set-up (#331); a missing owner is added in the members form. -->
        <OwnerCard
          unit={team}
          level="team"
          onAssign={(roleId) => {
            addRole = roleId;
            void focusSoon('[data-member-add]');
          }}
        />
      {/if}
      <!-- What the product needs from the line and its Mindestzusage (#318), once the file has skills or demands. -->
      {#if $workspace.skills?.length || $workspace.teams.some((x) => x.demands?.length)}
        <DemandCard {team} />
      {/if}
      {#key epoch}
        <section class="card" aria-labelledby="{uid}-members-h">
          <h3 id="{uid}-members-h">{$t('team.members')}</h3>
          {@render info()}
          {#if grouped.length === 0}
            <p class="empty">{$t('team.members.empty')}</p>
          {:else}
            <ul class="members" aria-label={$t('team.members.caption', { team: team.name })}>
              {#each grouped as member (member.personId)}
                {@const colour = roleColour(member.roleIds[0]!)}
                {@const name = personName(member.personId)}
                {@const over = overText(member.personId)}
                <li>
                  <span
                    class="avatar"
                    aria-hidden="true"
                    style:background={colour}
                    style:color={inkOn(colour)}>{initials(name)}</span
                  >
                  <span class="who">
                    <span class="name">{name}</span>
                    {#if withLine}
                      {@const unit = lineUnitOf(member.personId)}
                      {#if unit}
                        <UnitChip selection={lineSelection(unit.id)} name={unit.name} line />
                      {:else if !$presenting}
                        <span class="no-line">{$t('cross.noLine')}</span>
                      {/if}
                    {/if}
                    {#each member.roleIds as roleId (roleId)}
                      {#if assignmentOf($workspace, team.id, member.personId, roleId)}
                        <ImpactTag
                          ws={$workspace}
                          teamId={team.id}
                          personId={member.personId}
                          {roleId}
                        />
                      {/if}
                    {/each}
                    <span class="chips">
                      {#each member.roleIds as roleId (roleId)}
                        <span class="chip" style:--c={roleColour(roleId)}
                          >{roleName(roleId)}<button
                            type="button"
                            class="chip-remove"
                            data-no-present
                            aria-describedby={describe('member-remove')}
                            onclick={() => askRemoveMember(member.personId, roleId)}
                            aria-label={$t('team.members.remove', {
                              person: name,
                              role: roleName(roleId),
                            })}>{@render cross()}</button
                          ></span
                        >
                      {/each}
                    </span>
                  </span>
                  <span class="hours-cell">
                    {#if $presenting}
                      <span class="hours"
                        >{formatNumber($locale, hoursOf(member.personId), 1)}
                        {$t('settings.people.unit')}</span
                      >
                    {:else}
                      <label class="hours">
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={hoursOf(member.personId)}
                          aria-label={$t('team.members.hoursOf', { name, team: team.name })}
                          aria-invalid={errors[`hours-${member.personId}`] ? 'true' : undefined}
                          aria-describedby={[
                            describe(`hours-${member.personId}`),
                            over ? `${uid}-over-${member.personId}` : undefined,
                          ]
                            .filter(Boolean)
                            .join(' ') || undefined}
                          onchange={(e) => setHours(member.personId, e)}
                        />
                        <span aria-hidden="true">{$t('settings.people.unit')}</span>
                      </label>
                    {/if}
                    {#if over}
                      <span class="over" id="{uid}-over-{member.personId}" data-overbooked
                        >{over}</span
                      >
                    {/if}
                  </span>
                  {@render err(`hours-${member.personId}`)}
                  {#if !$presenting}
                    <ContextNote personId={member.personId} teamId={team.id} {name} />
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
          {@render err('member-remove')}

          {#if roles.length === 0}
            <p class="empty">{$t('team.members.needs')}</p>
          {:else}
            <form class="row add-row" data-no-present onsubmit={addMember}>
              <div class="field grow">
                <label for="{uid}-add-person">{$t('team.members.person')}</label>
                <input
                  id="{uid}-add-person"
                  data-member-add
                  list="{uid}-people"
                  autocomplete="off"
                  placeholder={$t('team.members.person.placeholder')}
                  bind:value={addName}
                  aria-invalid={errors['member-add'] ? 'true' : undefined}
                  aria-describedby={[describe('member-add'), addHint ? `${uid}-context` : undefined]
                    .filter(Boolean)
                    .join(' ') || undefined}
                  oninput={() => clearError('member-add')}
                />
                <datalist id="{uid}-people">
                  {#each others as person (person.id)}
                    <option value={person.name}></option>
                  {/each}
                </datalist>
              </div>
              <div class="field grow">
                <label for="{uid}-add-role">{$t('team.members.role')}</label>
                <select
                  id="{uid}-add-role"
                  value={roleChoice}
                  aria-invalid={errors['member-add'] ? 'true' : undefined}
                  aria-describedby={describe('member-add')}
                  onchange={(e) => {
                    addRole = e.currentTarget.value;
                    clearError('member-add');
                  }}
                >
                  {#each roles as role (role.id)}
                    <option value={role.id}>{role.name}</option>
                  {/each}
                </select>
              </div>
              <div class="field hours-field">
                <label for="{uid}-add-hours">{$t('team.members.hours')}</label>
                <input
                  id="{uid}-add-hours"
                  type="number"
                  min="0"
                  step="0.5"
                  placeholder={String(defaultHours)}
                  value={addHours ?? elsewhere?.left ?? ''}
                  aria-describedby={[elsewhere && `${uid}-elsewhere`, preview && `${uid}-preview`]
                    .filter(Boolean)
                    .join(' ') || undefined}
                  oninput={(e) => {
                    const v = e.currentTarget.value;
                    addHours = v.trim() === '' ? null : Number(v);
                  }}
                />
              </div>
              <div class="context-live" aria-live="polite">
                {#if addHint}
                  <div class="context-callout" id="{uid}-context" data-context-add>
                    <span class="mark" aria-hidden="true">!</span>
                    <div class="body">
                      <p>
                        <strong
                          >{$t('context.titleIfAdded', {
                            person: addHint.name,
                            team: team.name,
                            count: addHint.teams,
                          })}</strong
                        >
                        {$t('context.rule', {
                          count: addHint.teams,
                          loss: formatPercent($locale, addHint.loss),
                        })}
                      </p>
                      <label class="check">
                        <input type="checkbox" bind:checked={addOverride} />
                        <span>{$t('context.override')}</span>
                      </label>
                      {#if addOverride}
                        <div class="field">
                          <label for="{uid}-add-reason">{$t('context.reason')}</label>
                          <input
                            id="{uid}-add-reason"
                            maxlength={LIMITS.textChars}
                            autocomplete="off"
                            bind:value={addReason}
                            aria-describedby="{uid}-add-reason-hint"
                          />
                          <p class="reason-hint" id="{uid}-add-reason-hint">
                            {$t('context.reason.hint')}
                          </p>
                        </div>
                      {/if}
                    </div>
                  </div>
                {/if}
              </div>
              <button type="submit" class="secondary add"
                >{@render plus()}{$t('team.members.add')}</button
              >
            </form>
            {#if elsewhere}
              <p class="hint" id="{uid}-elsewhere" data-no-present>
                {$t('team.people.left', {
                  name: elsewhere.name,
                  units: elsewhere.places,
                  hours: hours(elsewhere.hours),
                  left: hours(elsewhere.left),
                })}
                {#if elsewhere.left === 0}{$t('team.people.noneLeft')}{/if}
              </p>
            {/if}
            {#if preview}
              {@const after = {
                name: preview.name,
                hours: formatNumber($locale, preview.after.hours, 1),
                share: formatPercent($locale, preview.after.share),
              }}
              <p class="hint" id="{uid}-preview" data-member-preview data-no-present>
                {before
                  ? $t('team.members.preview', {
                      ...after,
                      before: formatPercent($locale, before.share),
                    })
                  : $t('team.members.previewNew', after)}
              </p>
            {/if}
            {#if preview?.check}
              <div class="impact-preview" data-no-present>
                <ImpactCheck
                  ws={preview.ws}
                  teamId={team.id}
                  personId={preview.personId}
                  roleId={roleChoice}
                  name={preview.name}
                  overall={false}
                />
              </div>
            {/if}
            {@render err('member-add')}
          {/if}
        </section>
      {/key}
      <!-- Like Members, Assumptions start afresh with each epoch (see Problems). -->
      {#key epoch}
        <section class="card" data-no-present aria-labelledby="{uid}-assumptions-h">
          <h3 id="{uid}-assumptions-h">{$t('team.assumptions')}</h3>
          <p class="hint">{$t('team.assumptions.hint')}</p>
          {#if Object.keys(team.assumptions).length === 0}
            <p class="empty">{$t('team.assumptions.empty')}</p>
          {:else}
            <div class="heads" aria-hidden="true">
              <span>{$t('team.assumption.key')}</span><span class="value-head"
                >{$t('team.assumption.value')}</span
              >
            </div>
            <ul class="assumptions">
              {#each Object.entries(team.assumptions) as [key, value] (key)}
                <li>
                  <div class="row line-row">
                    <input
                      class="grow"
                      type="text"
                      data-as-key={key}
                      value={key}
                      aria-label={$t('team.assumption.rename', { key })}
                      aria-invalid={errors[`as-${key}`] ? 'true' : undefined}
                      aria-describedby={describe(`as-${key}`)}
                      onchange={(e) => rekey(key, e)}
                    />
                    <input
                      class="value"
                      type="number"
                      step="any"
                      {value}
                      aria-label={$t('team.assumption.revalue', { key })}
                      aria-invalid={errors[`as-${key}`] ? 'true' : undefined}
                      aria-describedby={describe(`as-${key}`)}
                      onchange={(e) => revalue(key, e)}
                    />
                    <button
                      type="button"
                      class="icon-button"
                      aria-label={$t('team.assumption.delete', { key })}
                      aria-describedby={describe(`as-${key}`)}
                      onclick={() => removeAssumption(key)}>{@render cross()}</button
                    >
                  </div>
                  {@render err(`as-${key}`)}
                </li>
              {/each}
            </ul>
          {/if}

          <form class="row add-row" onsubmit={addAssumption}>
            <div class="field grow">
              <label for="{uid}-as-new">{$t('team.assumption.new')}</label>
              <input
                id="{uid}-as-new"
                type="text"
                data-as-add
                bind:value={newKey}
                aria-invalid={errors['as-add'] ? 'true' : undefined}
                aria-describedby={describe('as-add')}
              />
            </div>
            <div class="field">
              <label for="{uid}-as-new-value">{$t('team.assumption.newValue')}</label>
              <input
                id="{uid}-as-new-value"
                class="value"
                type="number"
                step="any"
                value={newValue}
                oninput={(e) => (newValue = e.currentTarget.value)}
                aria-invalid={errors['as-add'] ? 'true' : undefined}
                aria-describedby={describe('as-add')}
              />
            </div>
            <button type="submit" class="secondary add"
              >{@render plus()}{$t('team.assumption.add')}</button
            >
          </form>
          {@render err('as-add')}
        </section>
      {/key}
    </div>
    <!-- The workspace-wide pools, folded away so the page shows only this team's people (#231). -->
    <details class="pool" data-no-present bind:open={poolOpen}>
      <summary
        >{$t('team.pool')}
        <span class="count"
          >{$t($workspace.people.length === 1 ? 'overview.people.one' : 'overview.people.other', {
            n: $workspace.people.length,
          })}, {$t(
            $workspace.roles.length === 1 ? 'team.pool.roles.one' : 'team.pool.roles.other',
            { n: $workspace.roles.length },
          )}</span
        ></summary
      >
      <!-- Built only when unfolded: a pool of ~500 people costs a slow device a second (#315). -->
      {#if poolOpen}
        <p class="hint">
          {$t(withLine ? 'team.pool.hintLine' : 'team.pool.hint', { team: team.name })}
        </p>
        <div class="cards">
          <!-- Outside the key blocks: the lists keep focus while they change the workspace. -->
          <div class="card">
            {#if withLine}
              <!-- With a line, people are kept in Line › Staff only (#8): here they are read-only,
                   with the line unit they belong to. -->
              <section class="people-ro" data-people-readonly aria-labelledby="{uid}-people-ro-h">
                <h3 id="{uid}-people-ro-h">{$t('settings.people')}</h3>
                <p class="hint">{$t('team.pool.lineHint')}</p>
                <button
                  type="button"
                  class="to-staff"
                  data-edit-in-line
                  onclick={() => openPlace(LINE_ROOT, 'people')}
                  >{$t('team.pool.editInLine')}</button
                >
                <ul>
                  {#each $workspace.people as person (person.id)}
                    {@const unit = lineUnitOf(person.id)}
                    {@const over = overText(person.id)}
                    <li>
                      <span class="name">{person.name}</span>
                      {#if unit}
                        <UnitChip selection={lineSelection(unit.id)} name={unit.name} line />
                      {:else}
                        <span class="no-line">{$t('cross.noLine')}</span>
                      {/if}
                      <span class="teams-of"
                        >{teamsOf(person.id, !!unit)}{#if over}
                          <span class="over" data-overbooked>{over}</span>{/if}</span
                      >
                    </li>
                  {/each}
                </ul>
              </section>
            {:else}
              <ListEditor
                kind="people"
                items={$workspace.people}
                heading={$t('settings.people')}
                hint={$t('team.people.hint')}
                addLabel={$t('settings.people.add')}
                create={(name) => ({ name })}
                confirmRemove={confirmPerson}
              >
                {#snippet extra(person)}
                  {@const over = overText(person.id)}
                  <span class="teams-of"
                    >{teamsOf(person.id)}{#if over}
                      <span class="over" data-overbooked>{over}</span>{/if}</span
                  >
                {/snippet}
              </ListEditor>
            {/if}
          </div>
          <div class="card">
            <RoleList sprint={team?.cadence.kind === 'sprint'} />
          </div>
        </div>
      {/if}
    </details>
  {/if}
</div>

<ConfirmDialog
  open={staffedRemove !== null}
  title={$t('team.members.staffed.title', { name: personName(staffedRemove?.personId ?? '') })}
  message={$t('team.members.staffed.message', { name: personName(staffedRemove?.personId ?? '') })}
  confirmLabel={$t('team.members.staffed.confirm')}
  discard={false}
  onchoose={onStaffedChoice}
/>

<style>
  .who > :global(.unit-chip),
  .no-line {
    align-self: flex-start;
    margin-top: 0.15rem;
  }
  .no-line {
    font-size: 0.8rem;
    color: var(--text-muted);
  }
  .impact-preview {
    margin-top: 0.75rem;
    padding: 0.9rem 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .pool {
    margin-top: 1.5rem;
    padding-top: 1rem;
    border-top: 1px solid var(--border);
  }
  .pool summary {
    width: fit-content;
    min-height: 2.75rem;
    padding-block: 0.6rem;
    color: var(--accent-text);
    font-weight: 600;
    cursor: pointer;
  }
  .people-ro ul {
    margin: 0.75rem 0 0;
    padding: 0;
    list-style: none;
  }
  .people-ro li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.6rem;
    padding: 0.5rem 0;
    border-top: 1px solid var(--border);
  }
  .people-ro .teams-of {
    flex-basis: 100%;
    font-size: 0.85rem;
    color: var(--text-muted);
  }
  .people-ro .teams-of:empty {
    display: none;
  }
  .to-staff {
    min-height: 2.75rem;
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent-text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .pool .count {
    margin-left: 0.5rem;
    color: var(--text-muted);
    font-weight: 400;
  }
  /* Cards flow in reading order: at most two per row, one below the other on a phone. */
  .cards {
    display: grid;
    grid-template-columns: repeat(
      auto-fill,
      minmax(min(100%, max(26rem, calc((100% - 1.25rem) / 2))), 1fr)
    );
    gap: 1.25rem;
    align-items: start;
  }
  .card {
    min-width: 0;
  }
  h3 {
    margin: 0 0 0.35rem;
  }
  .hint,
  .empty {
    margin: 0 0 1rem;
    color: var(--text-muted);
  }
  .info {
    display: flex;
    gap: 0.6rem;
    margin: 0.5rem 0 1rem;
    padding: 0.75rem 0.9rem;
    border-radius: var(--radius);
    background: var(--accent-soft);
    color: var(--accent-text);
  }
  .info p {
    margin: 0;
  }
  .info svg {
    flex: none;
    width: 1.15rem;
    height: 1.15rem;
    margin-top: 0.1rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }
  .members,
  .assumptions {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .members li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    padding: 0.6rem 0;
    border-bottom: 1px solid var(--border);
  }
  .avatar {
    flex: none;
    display: grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    border-radius: 50%;
    font-size: 0.85rem;
    font-weight: 700;
  }
  .who {
    display: flex;
    flex-direction: column;
    min-width: 0;
    margin-right: auto;
  }
  .name {
    font-weight: 650;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin-top: 0.2rem;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.15rem;
    padding: 0.05rem 0.2rem 0.05rem 0.55rem;
    border-radius: 999px;
    font-size: 0.8rem;
    font-weight: 600;
    background: color-mix(in srgb, var(--c) 14%, transparent);
    color: var(--text);
  }
  :global(#app) .chip-remove {
    display: inline-grid;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    box-shadow: none;
    color: var(--text-muted);
  }
  .chip-remove svg {
    width: 0.8rem;
    height: 0.8rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.4;
    stroke-linecap: round;
  }
  .hours {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.85rem;
    color: var(--text-muted);
    white-space: nowrap;
  }
  .hours input {
    width: 4.5rem;
  }
  .hours-field {
    width: 9.5rem;
  }
  /* The hours with the over-hours flag right under them (#291). */
  .hours-cell {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.3rem;
  }
  /* On phones, where the hours wrap onto their own line, align them left. */
  @media (max-width: 600px) {
    .hours-cell {
      align-items: flex-start;
    }
  }
  .over {
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    background: var(--warn-soft);
    color: var(--warn);
    font-size: 0.8rem;
    font-weight: 600;
  }
  .teams-of .over {
    display: block;
    width: fit-content;
    margin-top: 0.2rem;
  }
  .teams-of {
    font-size: 0.85rem;
    color: var(--text-muted);
  }
  .members li :global(.field-error) {
    flex-basis: 100%;
    margin: 0;
  }
  /* The context-switch hint before adding someone (#321), as in the staffing dialog design. */
  .context-live {
    flex-basis: 100%;
  }
  .context-live:empty {
    display: none;
  }
  .context-callout {
    display: flex;
    gap: 0.7rem;
    padding: 0.85rem 1rem;
    border-radius: var(--radius);
    background: var(--warn-soft);
    color: var(--text);
  }
  .context-callout .mark {
    flex: none;
    display: grid;
    place-items: center;
    width: 1.35rem;
    height: 1.35rem;
    border-radius: 50%;
    background: var(--surface);
    color: var(--warn);
    font-weight: 800;
    font-size: 0.85rem;
  }
  .context-callout .body {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
  }
  .context-callout p {
    margin: 0;
  }
  .context-callout .check {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    min-height: 2.75rem;
  }
  .context-callout .reason-hint {
    color: var(--text-muted);
    font-size: 0.85rem;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.5rem 0.75rem;
  }
  .add-row {
    margin-top: 1rem;
    padding-top: 1rem;
    border-top: 1px dashed var(--border-strong);
  }
  .line-row {
    align-items: center;
    margin-bottom: 0.4rem;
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
  .value {
    width: 6.5rem;
  }
  .add {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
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
  .heads {
    display: flex;
    gap: 0.75rem;
    margin: 0.5rem 3.25rem 0.2rem 0;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--text-muted);
  }
  .heads > :first-child {
    flex: 1;
  }
  .value-head {
    width: 6.5rem;
  }
  @media (forced-colors: active) {
    .avatar {
      border: 1px solid CanvasText;
    }
  }
</style>
