<script lang="ts">
  /**
   * A small info button beside a column header that opens a short explanation (usability
   * finding 26). It works by click, Enter and Space, not by hover alone; Escape, a click outside
   * and the button itself close it. The popover sits in the top layer, so table scrolling does
   * not clip it, and it is placed below the button.
   */
  import { translate as t } from '../../i18n';

  let { text, label }: { text: string; label: string } = $props();

  const uid = $props.id();
  let button: HTMLButtonElement | undefined = $state();
  let panel: HTMLDivElement | undefined = $state();
  let open = $state(false);

  function place() {
    if (!button || !panel) return;
    const r = button.getBoundingClientRect();
    const width = Math.min(20 * 16, window.innerWidth - 32);
    const left = Math.max(
      16,
      Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 16),
    );
    panel.style.width = `${width}px`;
    panel.style.left = `${left}px`;
    panel.style.top = `${r.bottom + 6}px`;
  }

  function onToggle(event: Event) {
    open = (event as ToggleEvent).newState === 'open';
    if (open) place();
  }
</script>

<button
  type="button"
  class="info"
  aria-label={$t('load.col.info', { name: label })}
  aria-expanded={open}
  aria-controls="{uid}-info"
  popovertarget="{uid}-info"
  bind:this={button}
  ><svg viewBox="0 0 24 24" aria-hidden="true"
    ><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.01" /></svg
  ></button
>
<div
  class="info-panel"
  id="{uid}-info"
  popover="auto"
  role="note"
  bind:this={panel}
  ontoggle={onToggle}
>
  {text}
</div>

<style>
  :global(#app) button.info {
    display: inline-grid;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    min-width: 1.5rem;
    margin-inline-start: 0.15rem;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    box-shadow: none;
    color: var(--text-muted);
    vertical-align: middle;
    cursor: pointer;
  }
  :global(#app) button.info:hover,
  :global(#app) button.info[aria-expanded='true'] {
    background: var(--accent-soft);
    color: var(--accent-text);
  }
  /* Bigger hit area without moving the header text (WCAG 2.5.8 target size). */
  button.info::after {
    content: '';
    position: absolute;
    inset: -0.25rem;
  }
  button.info {
    position: relative;
  }
  svg {
    width: 1.05rem;
    height: 1.05rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }
  .info-panel {
    position: fixed;
    inset: auto;
    margin: 0;
    padding: 0.6rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-lg);
    font-size: 0.875rem;
    font-weight: 400;
    line-height: 1.45;
    text-align: start;
    white-space: normal;
    text-transform: none;
    letter-spacing: normal;
  }
</style>
