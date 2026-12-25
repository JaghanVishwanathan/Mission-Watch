import { DatePipe, DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { describeError, MIN_SAMPLE_FOR_RATE } from '../../core/data';
import { HistoryRepository } from '../../core/data/history/history-repository';
import { ScheduleHistoryService } from '../../core/data/schedule/schedule-history.service';
import { ThemeService } from '../../core/state/theme.service';
import { formatLaunchTime } from '../../core/util/launch-time';
import { rocketReliability, successByPeriod } from '../../core/util/reliability';
import {
  analyseSchedules,
  MIN_CASES,
  MODEL_TARGETS,
  PostponementGroup,
  WINDOW_DAYS,
} from '../../core/util/schedule-analysis';
import { STATUS_INFO } from '../../core/util/status';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { PageHeader } from '../../shared/ui/page-header';
import { Skeleton } from '../../shared/ui/skeleton';
import { StatTile } from '../../shared/ui/stat-tile';
import { PALETTES } from '../analytics/chart-options';
import { ChartPanel } from '../analytics/chart-panel';
import { bucketOption, reliabilityOption, successTrendOption } from './intelligence-charts';

const YEARS = 10;
const TOP_ROCKETS = 12;
const TOP_GROUPS = 8;

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

/** FR-10. Observations only: no probability is shown until a model has been evaluated (FR-11). */
@Component({
  selector: 'mw-intelligence',
  imports: [
    ChartPanel,
    DatePipe,
    EmptyState,
    ErrorState,
    PageHeader,
    RouterLink,
    Skeleton,
    StatTile,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './intelligence.html',
  styleUrl: './intelligence.scss',
})
export class Intelligence {
  private readonly schedules = inject(ScheduleHistoryService);
  private readonly historyData = inject(HistoryRepository);
  private readonly theme = inject(ThemeService);
  private readonly reducedMotion =
    inject(DOCUMENT).defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  private readonly palette = computed(() => PALETTES[this.theme.theme()]);

  protected readonly describeError = describeError;
  protected readonly formatLaunchTime = formatLaunchTime;
  protected readonly status = STATUS_INFO;
  protected readonly windowDays = WINDOW_DAYS;
  protected readonly minCases = MIN_CASES;
  protected readonly minSample = MIN_SAMPLE_FOR_RATE;
  protected readonly fromYear = new Date().getFullYear() - YEARS + 1;

  protected readonly dataset = rxResource({ stream: () => this.schedules.dataset() });
  protected readonly history = rxResource({ stream: () => this.historyData.load() });

  protected readonly analysis = computed(() => {
    const d = this.dataset.hasValue() ? this.dataset.value() : null;
    return d?.launches.length ? analyseSchedules(d.launches) : undefined;
  });

  protected readonly tiles = computed(() => {
    const a = this.analysis();
    if (!a) return [];
    return [
      { label: 'Launches tracked', value: a.tracked, hint: `${a.observations} observations` },
      {
        label: 'Days observed',
        value: a.days,
        hint: 'From the first to the latest observation',
      },
      {
        label: 'Launches that changed',
        value: a.launchesChanged,
        hint: 'Date, status or precision',
      },
      {
        label: 'Moved later',
        value: a.changes.later,
        hint: `${a.changes.earlier} moved earlier`,
      },
    ];
  });

  protected readonly certaintyChart = computed(() => {
    const a = this.analysis();
    if (!a) return undefined;
    return {
      total: a.certainty.reduce((n, b) => n + b.count, 0),
      options: bucketOption(a.certainty, 'Launches', this.palette(), this.reducedMotion),
      rows: a.certainty.map((b) => ({ label: b.label, count: b.count })),
    };
  });

  protected readonly movesChart = computed(() => {
    const a = this.analysis();
    const total = a?.moves.reduce((n, b) => n + b.count, 0);
    if (!a || !total) return undefined;
    return {
      total,
      options: bucketOption(a.moves, 'Date changes', this.palette(), this.reducedMotion),
      rows: a.moves.map((b) => ({ label: b.label, count: b.count })),
    };
  });

  protected readonly comparisons = computed(() => {
    const a = this.analysis();
    if (!a) return [];
    const top = (g: PostponementGroup[]) => g.filter((x) => x.cases).slice(0, TOP_GROUPS);
    return [
      { heading: 'Provider', rows: top(a.byProvider) },
      { heading: 'Rocket', rows: top(a.byVehicle) },
    ].filter((c) => c.rows.length);
  });

  protected readonly progress = computed(() => {
    const a = this.analysis();
    const row = (label: string, value: number, target: number) => ({
      label,
      value,
      target,
      percent: Math.min(100, Math.floor((value / target) * 100)),
    });
    return [
      row('Launches followed for seven days', a?.overall.cases ?? 0, MODEL_TARGETS.cases),
      row('Of those, postponed', a?.overall.postponed ?? 0, MODEL_TARGETS.postponed),
      row('Days observed', a?.days ?? 0, MODEL_TARGETS.days),
    ];
  });
  protected readonly enoughData = computed(() => this.progress().every((p) => p.value >= p.target));

  protected readonly rockets = computed(() => {
    if (!this.history.hasValue()) return undefined;
    const all = rocketReliability(this.history.value().records, this.fromYear, MIN_SAMPLE_FOR_RATE);
    if (!all.length) return undefined;
    return {
      options: reliabilityOption(all.slice(0, TOP_ROCKETS), this.palette(), this.reducedMotion),
      rows: all.map((r) => ({
        name: r.name,
        launches: r.launches,
        rate: pct(r.rate),
        interval: this.range(r.interval),
      })),
    };
  });

  protected readonly trend = computed(() => {
    if (!this.history.hasValue()) return undefined;
    const rows = successByPeriod(this.history.value().records);
    if (!rows.length) return undefined;
    return {
      options: successTrendOption(rows, this.palette(), this.reducedMotion),
      rows: rows.map((r) => ({
        label: r.label,
        launches: r.launches.toLocaleString(),
        rate: pct(r.rate),
      })),
    };
  });

  protected share(g: PostponementGroup): string {
    return g.rate === null ? `n < ${MIN_CASES}` : pct(g.rate);
  }

  protected range(i: { low: number; high: number } | null): string {
    return i ? `${pct(i.low)} to ${pct(i.high)}` : '–';
  }
}
