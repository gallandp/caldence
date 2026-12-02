<script lang="ts" module>
  export type MenuItem = { label: string; danger?: boolean; run: () => void };
</script>

<script lang="ts">
  /**
   * A quiet "…" button that opens a short action menu (#598). The menu sits in the top layer
   * (popover), so lists don't clip it; Escape and a click outside close it.
   */
  let { label, items }: { label: string; items: MenuItem[] } = $props();

  const uid = $props.id();
  let button: HTMLButtonElement | undefined = $state();
  let panel: HTMLDivElement | undefined = $state();
  let open = $state(false);

  function onToggle(event: Event) {
    open = (event as ToggleEvent).newState === 'open';
    if (!open || !button || !panel) return;
    const r = button.getBoundingClientRect();
    const width = panel.offsetWidth;
    panel.style.left = `${Math.max(16, Math.min(r.right - width, window.innerWidth - width - 16))}px`;
    const below = r.bottom + 4;
    const fits = below + panel.offsetHeight < window.innerHeight - 8;
    panel.style.top = `${fits ? below : Math.max(8, r.top - panel.offsetHeight - 4)}px`;
    panel.querySelector('button')?.focus();
    // A fixed menu would drift from its button on scroll: close it instead.
    const close = () => panel?.hidePopover();
    window.addEventListener('scroll', close, { capture: true, once: true });
  }
  function onKey(event: KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const all = [...(panel?.querySelectorAll('button') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = (i + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length;
    all[next]?.focus();
  }
  function choose(item: MenuItem) {
    panel?.hidePopover();
    button?.focus();
    item.run();
  }
</script>

<button
  type="button"
  class="row-more"
  aria-label={label}
  aria-haspopup="menu"
  aria-expanded={open}
  popovertarget="{uid}-menu"
  bind:this={button}
  ><svg viewBox="0 0 24 24" aria-hidden="true"
    ><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle
      cx="19"
      cy="12"
      r="1.6"
    /></svg
  ></button
>
<div
  class="menu"
  id="{uid}-menu"
  popover="auto"
  role="menu"
  aria-label={label}
  tabindex="-1"
  bind:this={panel}
  ontoggle={onToggle}
  onkeydown={onKey}
>
  {#each items as item (item.label)}
    <button type="button" role="menuitem" class:danger={item.danger} onclick={() => choose(item)}
      >{item.label}</button
    >
  {/each}
</div>

<style>
  :global(#app) button.row-more {
    display: inline-grid;
    place-items: center;
    width: 44px;
    height: 44px;
    min-width: 44px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    box-shadow: none;
    color: var(--text-muted);
    cursor: pointer;
  }
  :global(#app) button.row-more:hover,
  :global(#app) button.row-more[aria-expanded='true'] {
    background: var(--accent-soft);
    color: var(--accent-text);
  }
  button.row-more svg {
    width: 1.25rem;
    height: 1.25rem;
    fill: currentColor;
  }
  .menu {
    position: fixed;
    inset: auto;
    margin: 0;
    min-width: 12rem;
    padding: 0.3rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--bg);
    color: var(--text);
    box-shadow: 0 8px 28px rgb(0 0 0 / 0.18);
  }
  :global(#app) .menu button {
    display: block;
    width: 100%;
    min-height: 44px;
    padding: 0 0.75rem;
    border: 0;
    border-radius: calc(var(--radius) - 2px);
    background: transparent;
    box-shadow: none;
    color: inherit;
    text-align: start;
    font: inherit;
    cursor: pointer;
  }
  :global(#app) .menu button:hover,
  :global(#app) .menu button:focus-visible {
    background: var(--accent-soft);
  }
  :global(#app) .menu button.danger {
    color: var(--danger);
  }
</style>
