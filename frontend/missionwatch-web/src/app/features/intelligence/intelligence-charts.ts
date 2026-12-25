import type { EChartsCoreOption } from 'echarts/core';
import { PeriodRate, RocketReliability } from '../../core/util/reliability';
import { Bucket } from '../../core/util/schedule-analysis';
import { base, categoryAxis, ChartPalette, valueAxis } from '../analytics/chart-options';

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

export function bucketOption(
  rows: Bucket[],
  name: string,
  p: ChartPalette,
  reducedMotion: boolean,
): EChartsCoreOption {
  const b = base(p, reducedMotion, `Horizontal bar chart. ${name} in ${rows.length} groups.`);
  const ordered = [...rows].reverse();
  return {
    ...b,
    grid: { left: 8, right: 40, top: 8, bottom: 8, containLabel: true },
    tooltip: {
      ...(b['tooltip'] as object),
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
    },
    xAxis: { ...valueAxis(p), axisLabel: { show: false } },
    yAxis: categoryAxis(
      p,
      ordered.map((r) => r.label),
      { axisLabel: { color: p.text, fontSize: 12 } },
    ),
    series: [
      {
        name,
        type: 'bar',
        data: ordered.map((r) => r.count),
        barMaxWidth: 18,
        itemStyle: { color: p.series, borderRadius: [0, 4, 4, 0] },
        label: { show: true, position: 'right', color: p.muted, fontSize: 11 },
      },
    ],
  };
}

/** A dot for the observed share and a bar for its 95% interval. */
export function reliabilityOption(
  rows: RocketReliability[],
  p: ChartPalette,
  reducedMotion: boolean,
): EChartsCoreOption {
  const b = base(
    p,
    reducedMotion,
    `Success share with 95% interval for ${rows.length} rockets. The table lists the values.`,
  );
  const ordered = [...rows].reverse();
  const lowest = Math.min(...rows.map((r) => r.interval.low), 1);
  return {
    ...b,
    grid: { left: 8, right: 20, top: 8, bottom: 8, containLabel: true },
    tooltip: {
      ...(b['tooltip'] as object),
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (items: { dataIndex: number }[]) => {
        const r = ordered[items[0].dataIndex];
        return `${r.name}<br>${pct(r.rate)} (${r.successes} of ${r.launches})<br>95% interval ${pct(r.interval.low)} to ${pct(r.interval.high)}`;
      },
    },
    xAxis: {
      ...valueAxis(p),
      minInterval: 0,
      min: Math.floor(lowest * 10) / 10,
      max: 1,
      axisLabel: {
        color: p.muted,
        fontSize: 11,
        formatter: (v: number) => `${Math.round(v * 100)}%`,
      },
    },
    yAxis: categoryAxis(
      p,
      ordered.map((r) => r.name),
      { axisLabel: { color: p.text, fontSize: 12 } },
    ),
    series: [
      {
        type: 'bar',
        stack: 'interval',
        silent: true,
        barWidth: 6,
        itemStyle: { color: 'transparent' },
        data: ordered.map((r) => r.interval.low),
      },
      {
        type: 'bar',
        stack: 'interval',
        silent: true,
        barWidth: 6,
        itemStyle: { color: p.series, opacity: 0.3, borderRadius: 3 },
        data: ordered.map((r) => r.interval.high - r.interval.low),
      },
      {
        type: 'scatter',
        symbolSize: 10,
        z: 3,
        itemStyle: { color: p.series, borderColor: p.tooltipBg, borderWidth: 2 },
        data: ordered.map((r) => r.rate),
      },
    ],
  };
}

export function successTrendOption(
  rows: PeriodRate[],
  p: ChartPalette,
  reducedMotion: boolean,
): EChartsCoreOption {
  const b = base(p, reducedMotion, `Line chart of success share over ${rows.length} periods.`);
  return {
    ...b,
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    tooltip: {
      ...(b['tooltip'] as object),
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: p.axis } },
      formatter: (items: { dataIndex: number }[]) => {
        const r = rows[items[0].dataIndex];
        return `${r.label}<br>${pct(r.rate)} (${r.successes.toLocaleString()} of ${r.launches.toLocaleString()})`;
      },
    },
    xAxis: categoryAxis(
      p,
      rows.map((r) => r.label),
      { boundaryGap: false },
    ),
    yAxis: {
      ...valueAxis(p),
      minInterval: 0,
      min: 0,
      max: 1,
      axisLabel: {
        color: p.muted,
        fontSize: 11,
        formatter: (v: number) => `${Math.round(v * 100)}%`,
      },
    },
    series: [
      {
        type: 'line',
        data: rows.map((r) => r.rate),
        symbol: 'circle',
        symbolSize: 8,
        lineStyle: { width: 2, color: p.series },
        itemStyle: { color: p.series },
      },
    ],
  };
}
