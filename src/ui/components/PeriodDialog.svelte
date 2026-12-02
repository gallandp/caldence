<script lang="ts">
  import { freeFte, setAssignmentFte, setAssignmentPeriod, unassign } from '../../core/line';
  import { today } from '../../core/period';
  import { workspace } from '../state/workspace';
  import type { Assignment, Demand } from '../../core/model';
  import type { Period } from '../../core/period';
  import { formatNumber, formatPeriod, locale, translate as t } from '../../i18n';
  import { applyOwn } from '../state/problems.svelte';

  /**
   * Changes the period of an existing assignment (#581) with the assign dialog's rules (#564):
   * within the demand's period, an empty field takes the demand's date, the end before the start
   * is an error that disables Save. It also changes the FTE and offers removing the person from
   * the demand (#601).
   */
  let {
    assignment,
    demand,
    name,
    onclose,
    onsaved,
    onremove,
  }: {
    assignment: Assignment;
    demand: Demand;
    name: string;
    onclose: () => void;
    onsaved: () => void;
    onremove: () => void;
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

  const tenth = (n: number) => Math.round(n * 10) / 10;
  // svelte-ignore state_referenced_locally
  let amount = $state(assignment.fte);
  /** The FTE field was touched: otherwise Save keeps the stored (maybe unrounded) value. */
  let touched = $state(false);
  /**
   * At most what the person has free without this assignment, over its period from today on (as
   * in the assign dialog, #563), at least 0.1.
   */
  const max = $derived.by(() => {
    const now = today();
    const start = from || assignment.from || demand.from;
    const end = to || assignment.to || demand.to;
    const within = { from: start && start > now ? start : now, ...(end ? { to: end } : {}) };
    const free = freeFte(unassign($workspace, assignment.id), assignment.personId, within);
    return Math.max(0.1, Math.floor(free * 10 + 1e-9) / 10);
  });
  const badFte = $derived(
    touched && (!Number.isFinite(amount) || amount < 0.1 || amount > max + 1e-9),
  );

  function save(event: Event) {
    event.preventDefault();
    if (badPeriod || badFte) return;
    const p: Period = {};
    if (from !== '') p.from = from;
    if (to !== '') p.to = to;
    const id = assignment.id;
    const fte = tenth(amount);
    const result = applyOwn((w) => {
      const r =
        !touched || fte === assignment.fte
          ? { ok: true as const, value: w }
          : setAssignmentFte(w, id, fte);
      return r.ok ? setAssignmentPeriod(r.value, id, p) : r;
    });
    if (result.ok) {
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
    <div class="field">
      <label for="{uid}-fte">{$t('assign.fte')}</label>
      <input
        id="{uid}-fte"
        type="number"
        min="0.1"
        {max}
        step="0.1"
        value={amount}
        aria-invalid={badFte ? 'true' : undefined}
        onchange={(e) => {
          const v = e.currentTarget.value;
          touched = true;
          amount = v.trim() === '' ? NaN : tenth(Number(v));
        }}
      />
    </div>
    {#if badFte}
      <p class="error" role="alert">
        {$t('assign.invalid', { max: formatNumber($locale, max, 1) })}
      </p>
    {/if}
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
      <button type="button" class="danger" data-unassign onclick={onremove}
        >{$t('assign.remove')}</button
      >
      <span class="spacer"></span>
      <button type="button" onclick={close}>{$t('dialog.cancel')}</button>
      <button type="submit" class="primary" disabled={badPeriod || badFte}
        >{$t('dialog.save')}</button
      >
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
  .field input[type='number'] {
    max-width: 8rem;
  }
  :global(#app) dialog .actions .danger {
    color: var(--danger);
  }
  .spacer {
    flex: 1;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: flex-end;
  }
</style>
