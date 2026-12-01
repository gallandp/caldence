<script lang="ts">
  import { translate as t } from '../../i18n';
  import ColourField, { PALETTE } from './ColourField.svelte';
  import ListEditor from './ListEditor.svelte';
  import { addItem } from '../../core/edit';
  import { applyOwn } from '../state/problems.svelte';
  import { workspace } from '../state/workspace';

  /** The workspace's roles (name, colour, order): on the team page and the area's structure page. */
  let {
    sprint = false,
  }: {
    /** The unit works in sprints: suggest a Scrum Master role while there is none. */
    sprint?: boolean;
  } = $props();
  const uid = $props.id();

  const hasScrumMaster = $derived($workspace.roles.some((r) => /scrum\s*master/i.test(r.name)));

  /** One click adds the role; it is never created on its own. */
  function addScrumMaster() {
    applyOwn((ws) =>
      addItem(ws, 'roles', {
        name: $t('roles.scrumMaster.name'),
        colour: PALETTE[ws.roles.length % PALETTE.length]!.hex,
      }),
    );
  }
</script>

<ListEditor
  kind="roles"
  items={$workspace.roles}
  heading={$t('settings.roles')}
  hint={$t('team.roles.hint')}
  addLabel={$t('settings.roles.add')}
  create={(name) => ({
    name,
    colour: PALETTE[$workspace.roles.length % PALETTE.length]!.hex,
  })}
>
  {#snippet extra(role, ctx)}
    <ColourField
      value={role.colour}
      label={$t('colour.of', { name: role.name })}
      onchange={(colour) => ctx.update({ colour })}
    />
    <!-- One half of an owner tandem (#331): business or technical owner of its unit. -->
    <select
      class="half"
      aria-label={$t('owner.roleHalf.label', { name: role.name })}
      aria-describedby="{uid}-owner-help"
      value={role.owner ?? ''}
      onchange={(e) => {
        const v = e.currentTarget.value;
        ctx.update({ owner: v === 'business' || v === 'technical' ? v : undefined });
      }}
    >
      <option value="">{$t('owner.roleHalf.none')}</option>
      <option value="business">{$t('owner.roleHalf.business')}</option>
      <option value="technical">{$t('owner.roleHalf.technical')}</option>
    </select>
  {/snippet}
</ListEditor>
<!-- What the owner choice means (#331), right below the roles that carry it. -->
<p class="help" id="{uid}-owner-help">{$t('owner.roleHalf.help')}</p>
{#if sprint && !hasScrumMaster}
  <div class="suggest" data-suggest-scrum-master>
    <p>{$t('roles.scrumMaster.suggest')}</p>
    <button type="button" onclick={addScrumMaster}>{$t('roles.scrumMaster.add')}</button>
  </div>
{/if}

<style>
  .help {
    margin: 0.75rem 0 0;
    color: var(--text-muted);
  }
  .suggest {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    margin-top: 0.75rem;
    padding: 0.6rem 0.75rem;
    border-radius: var(--radius);
    background: var(--surface-2);
  }
  .suggest p {
    margin: 0;
    flex: 1 1 14rem;
  }
  .half {
    width: auto;
    max-width: 10rem;
  }
</style>
