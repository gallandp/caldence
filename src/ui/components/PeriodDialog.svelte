<script lang="ts">
  import { setAssignmentPeriod } from '../../core/line';
  import type { Assignment, Demand } from '../../core/model';
  import type { Period } from '../../core/period';
  import { formatPeriod, locale, translate as t } from '../../i18n';
  import { applyOwn } from '../state/problems.svelte';

  /**
   * Changes the period of an existing assignment (#581) with the assign dialog's rules (#564):
   * within the demand's period, an empty field takes the demand's date, the end before the start
   * is an error that disables Save.
   */
  let {
    assignment,
    demand,
    name,
    onclose,
    onsaved,
  }: {
    assignment: Assignment;
    demand: Demand;
    name: string;
    onclose: () => void;
    onsaved: () => void;
  } = $props();

  const uid = $props.id();
  let dialog: HTMLDialogElement | undefined = $state();
  $effect(() => {
    if (dialog && !dialog.open) dialog.showModal();
  });

  // svelte-ignore state_referenced_locally
  let from = $state(assignment.from ?? '');
  // svelte-ignore state_referenced_locally
  let to = $state(assignment.to ?? '');
  const badPeriod = $derived(from !== '' && to !== '' && to < from);

  function save(event: Event) {
    event.preventDefault();
    if (badPeriod) return;
    const p: Period = {};
    if (from !== '') p.from = from;
    if (to !== '') p.to = to;
    const id = assignment.id;
    if (applyOwn((w) => setAssignmentPeriod(w, id, p)).ok) {
      dialog?.close();
      onsaved();
    }
  }

  function close() {
    dialog?.close();
    onclose();
  }

  function onCancel(event: Event) {
    event.preventDefault();
    event.stopPropagation();
    close();
  }
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="{uid}-title"
  oncancel={onCancel}
  onkeydown={(e) => e.key === 'Escape' && e.stopPropagation()}
  data-period-dialog
>
  {#if demand.from !== undefined || demand.to !== undefined}
    <p class="eyebrow">{$t('assign.demandPeriod', { period: formatPeriod($locale, demand) })}</p>
  {/if}
  <h2 id="{uid}-title">{$t('assign.editPeriod.title', { name })}</h2>
  <form novalidate onsubmit={save}>
    <fieldset class="period">
      <legend>{$t('assign.period')}</legend>
      <div class="field">
        <label for="{uid}-from">{$t('demand.from')}</label>
        <input id="{uid}-from" type="date" min={demand.from} max={demand.to} bind:value={from} />
      </div>
      <div class="field">
        <label for="{uid}-to">{$t('demand.to')}</label>
        <input
          id="{uid}-to"
          type="date"
          min={demand.from}
          max={demand.to}
          bind:value={to}
          aria-invalid={badPeriod ? 'true' : undefined}
        />
      </div>
    </fieldset>
    {#if badPeriod}
      <p class="error" role="alert">{$t('error.period.order', { path: $t('demand.to') })}</p>
    {/if}
    <div class="actions">
      <button type="button" onclick={close}>{$t('dialog.cancel')}</button>
      <button type="submit" class="primary" disabled={badPeriod}>{$t('dialog.save')}</button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    box-sizing: border-box;
    width: min(28rem, calc(100vw - 2 * var(--space)));
    max-height: calc(100dvh - 2 * var(--space));
    padding: calc(var(--space) * 1.5);
    background: var(--bg);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, var(--radius));
    box-shadow: var(--shadow-lg);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.5);
  }
  .eyebrow {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.85rem;
  }
  h2 {
    margin: 0.15rem 0 var(--space);
    font-size: 1.3rem;
    overflow-wrap: anywhere;
  }
  form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .period {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .period legend {
    margin-bottom: 0.25rem;
    padding: 0;
    font-weight: 600;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .error {
    margin: 0;
    color: var(--danger);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: flex-end;
  }
</style>
