<script lang="ts">
  import { addDays } from '../../core/date';
  import type { LineUnit } from '../../core/model';
  import { today } from '../../core/period';
  import {
    monthStarts,
    personTimeline,
    position,
    type Range,
    type TimelineBar,
  } from '../../core/timeline';
  import { formatNumber, formatPeriod, locale, translate as t } from '../../i18n';
  import { presenting } from '../state/present';
  import { workspace } from '../state/workspace';

  /**
   * The timeline of a line team (#564): per person the periods of their assignments as bars, and
   * under them a load band whose gaps show the free FTE and whose overbooked stretches are marked
   * with a pattern and "!", not by colour alone. The same data is a list for screen readers and
   * keyboards. While presenting, people are numbered instead of named.
   */
  let { unit }: { unit: LineUnit } = $props();
  const uid = $props.id();

  const ws = $derived($workspace);
  const fte = (n: number) => formatNumber($locale, n, 1);
  let zoom = $state<'quarter' | 'year'>('year');
  const now = today();
  const range = $derived.by((): Range => {
    const h = ws.settings.horizon;
    if (zoom === 'year') return h;
    const from = now > h.from && now < h.to ? now : h.from;
    return { from, to: addDays(from, 91) };
  });
  const rows = $derived(personTimeline(ws, unit.id, range));
  const months = $derived(monthStarts(range));
  const pct = (d: string) => `${position(range, d) * 100}%`;
  const width = (from: string, to: string) =>
    `${(position(range, addDays(to, 1)) - position(range, from)) * 100}%`;
  const nameOf = (i: number, name: string) =>
    $presenting ? $t('line.timeline.person', { n: i + 1 }) : name;
  const month = (d: string) =>
    new Intl.DateTimeFormat($locale, {
      month: 'short',
      ...(d.slice(5, 7) === '01' ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    }).format(new Date(`${d}T00:00:00Z`));
  const segText = (s: { from: string; to: string; free: number }) =>
    $t(s.free < 0 ? 'line.timeline.over' : 'line.timeline.free', {
      period: formatPeriod($locale, s),
      fte: fte(Math.abs(s.free)),
    });
  const barText = (b: { team: string; fte: number }) =>
    $t('line.timeline.bar', { team: b.team, fte: fte(b.fte) });
  /** A bar with its dates; a commitment without a period over the whole range has none. */
  const barFull = (b: TimelineBar) =>
    b.openStart && b.openEnd ? barText(b) : `${barText(b)} · ${formatPeriod($locale, b)}`;
</script>

<section class="timeline" aria-labelledby="{uid}-title" data-line-timeline>
  <div class="head">
    <h3 id="{uid}-title">{$t('line.timeline.title')}</h3>
    <div class="zoom" role="group" aria-label={$t('line.timeline.zoom')}>
      {#each ['quarter', 'year'] as const as z (z)}
        <button type="button" aria-pressed={zoom === z} onclick={() => (zoom = z)}
          >{$t(`line.timeline.${z}`)}</button
        >
      {/each}
    </div>
  </div>
  <p class="hint">{$t('line.timeline.hint')}</p>

  {#if rows.length === 0}
    <p class="hint">{$t('line.timeline.empty')}</p>
  {:else}
    <!-- The picture; the list below carries the same data for assistive technology. -->
    <div class="scroll" aria-hidden="true" data-timeline-chart>
      <div class="grid" class:wide={zoom === 'year'}>
        <div class="axis">
          {#each months as m (m)}
            <span class="tick" style:left={pct(m)}>{month(m)}</span>
          {/each}
        </div>
        {#each rows as r, i (r.personId)}
          <div class="row">
            <span class="who">{nameOf(i, r.name)}</span>
            <div class="track">
              {#each months as m (m)}<span class="rule" style:left={pct(m)}></span>{/each}
              {#if now >= range.from && now <= range.to}
                <span class="today" style:left={pct(now)}></span>
              {/if}
              {#each r.bars as b (b.id)}
                <span
                  class="bar"
                  class:open-start={b.openStart}
                  class:open-end={b.openEnd}
                  style:left={pct(b.from)}
                  style:width={width(b.from, b.to)}
                  title={barFull(b)}>{barText(b)}</span
                >
              {/each}
              <div class="load">
                {#each r.segments as s (s.from)}
                  <span
                    class="seg"
                    class:free={s.used === 0}
                    class:over={s.free < 0}
                    style:left={pct(s.from)}
                    style:width={width(s.from, s.to)}
                    title={segText(s)}>{s.free < 0 ? '!' : ''}</span
                  >
                {/each}
              </div>
            </div>
          </div>
        {/each}
      </div>
    </div>
    <p class="legend" aria-hidden="true">
      <span class="key today-key"></span>{$t('line.timeline.today')}
      <span class="key over-key"></span>{$t('line.timeline.overKey')}
    </p>

    <details class="list">
      <summary>{$t('line.timeline.list')}</summary>
      <ul data-timeline-list>
        {#each rows as r, i (r.personId)}
          <li>
            <strong>{nameOf(i, r.name)}</strong>
            <ul>
              {#each r.bars as b (b.id)}
                <li>{barFull(b)}</li>
              {/each}
              {#each r.segments.filter((s) => s.free !== 0) as s (s.from)}
                <li class:bad={s.free < 0}>{segText(s)}</li>
              {/each}
            </ul>
          </li>
        {/each}
      </ul>
    </details>
  {/if}
</section>

<style>
  .timeline {
    min-width: 0;
    padding: var(--space);
    border: 1px solid var(--border);
    border-radius: calc(var(--radius) * 1.5);
    background: var(--surface);
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  h3 {
    margin: 0;
    font-size: 1.05rem;
  }
  .hint {
    margin: 0.35rem 0 0.75rem;
    color: var(--text-muted);
    font-size: 0.85rem;
  }
  .zoom {
    display: inline-flex;
    padding: 2px;
    border-radius: 999px;
    background: var(--surface-2);
  }
  :global(#app) .zoom button {
    min-height: 2.75rem;
    padding: 0.3rem 0.9rem;
    border: 0;
    border-radius: 999px;
    background: none;
    box-shadow: none;
    color: var(--text-muted);
    font-weight: 600;
  }
  :global(#app) .zoom button[aria-pressed='true'] {
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow);
  }
  .scroll {
    overflow-x: auto;
  }
  .grid {
    --who: 8.5rem;
    min-width: 36rem;
  }
  .grid.wide {
    min-width: 60rem;
  }
  .axis {
    position: relative;
    height: 1.3rem;
    margin-left: var(--who);
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .tick {
    position: absolute;
    padding-left: 0.25rem;
    white-space: nowrap;
  }
  .row {
    display: flex;
    align-items: stretch;
    border-top: 1px solid var(--border);
  }
  .who {
    position: sticky;
    left: 0;
    z-index: 2;
    flex: none;
    width: var(--who);
    padding: 0.4rem 0.5rem 0.4rem 0;
    background: var(--surface);
    font-size: 0.9rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .track {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 0.35rem 0 0.3rem;
    min-height: 2.75rem;
  }
  .rule,
  .today {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--border);
  }
  .today {
    z-index: 1;
    width: 2px;
    background: var(--accent);
  }
  .bar {
    position: relative;
    box-sizing: border-box;
    height: 1.45rem;
    padding: 0 0.45rem;
    border-radius: 0.45rem;
    background: var(--accent-soft);
    border: 1px solid var(--accent);
    color: var(--accent-text);
    font-size: 0.75rem;
    font-weight: 600;
    line-height: 1.35rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .bar.open-start {
    border-left-style: dashed;
    border-top-left-radius: 0;
    border-bottom-left-radius: 0;
  }
  .bar.open-end {
    border-right-style: dashed;
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
  }
  .load {
    position: relative;
    height: 0.6rem;
    margin-top: auto;
  }
  .seg {
    position: absolute;
    top: 0;
    bottom: 0;
    box-sizing: border-box;
    border-radius: 3px;
    background: var(--ok-soft);
    border: 1px solid var(--ok);
    font-size: 0.55rem;
    font-weight: 800;
    line-height: 0.5rem;
    text-align: center;
  }
  .seg.free {
    background: none;
    border-style: dashed;
    border-color: var(--border-strong);
  }
  .seg.over {
    border-color: var(--danger);
    color: var(--danger);
    background: repeating-linear-gradient(135deg, var(--danger-soft) 0 4px, transparent 4px 7px);
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.5rem;
    margin: 0.6rem 0 0;
    font-size: 0.8rem;
    color: var(--text-muted);
  }
  .key {
    display: inline-block;
    width: 1rem;
    height: 0.6rem;
    border-radius: 3px;
  }
  .today-key {
    width: 2px;
    height: 0.9rem;
    background: var(--accent);
  }
  .over-key {
    margin-left: 0.5rem;
    border: 1px solid var(--danger);
    background: repeating-linear-gradient(135deg, var(--danger-soft) 0 4px, transparent 4px 7px);
  }
  .list {
    margin-top: 0.75rem;
    font-size: 0.9rem;
  }
  .list summary {
    min-height: 2.75rem;
    display: flex;
    align-items: center;
    cursor: pointer;
    color: var(--accent-text);
    font-weight: 600;
  }
  .list ul ul {
    margin: 0.15rem 0 0.5rem;
    color: var(--text-muted);
  }
  .bad {
    color: var(--danger);
  }
  @media (forced-colors: active) {
    .bar,
    .seg {
      forced-color-adjust: none;
      border-color: CanvasText;
    }
  }
</style>
