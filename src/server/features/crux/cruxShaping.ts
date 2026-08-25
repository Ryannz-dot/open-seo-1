import type {
  CruxDate,
  CruxHistoryRecord,
  CruxMetric,
  CruxRecord,
} from "@/server/lib/cruxClient";
import type { CruxSnapshotRecord, CruxWeeklyRow } from "@/types/schemas/crux";

const METRIC_KEYS = {
  lcpMs: "largest_contentful_paint",
  inpMs: "interaction_to_next_paint",
  cls: "cumulative_layout_shift",
  ttfbMs: "experimental_time_to_first_byte",
} as const;

function toNumber(value: number | string | null | undefined): number | null {
  if (value == null) return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

const pad = (part: number) => String(part).padStart(2, "0");

function formatCruxDate(date: CruxDate): string {
  return `${date.year}-${pad(date.month)}-${pad(date.day)}`;
}

function shapeMetric(
  metric: CruxMetric | undefined,
): CruxSnapshotRecord["lcpMs"] {
  const p75 = toNumber(metric?.percentiles?.p75);
  if (p75 == null) return null;
  const density = (index: number) => metric?.histogram?.[index]?.density ?? 0;
  return {
    p75,
    good: density(0),
    needsImprovement: density(1),
    poor: density(2),
  };
}

export function shapeCruxRecord(record: CruxRecord): CruxSnapshotRecord {
  return {
    lcpMs: shapeMetric(record.metrics?.[METRIC_KEYS.lcpMs]),
    inpMs: shapeMetric(record.metrics?.[METRIC_KEYS.inpMs]),
    cls: shapeMetric(record.metrics?.[METRIC_KEYS.cls]),
    ttfbMs: shapeMetric(record.metrics?.[METRIC_KEYS.ttfbMs]),
    collectionPeriod: record.collectionPeriod
      ? {
          firstDate: formatCruxDate(record.collectionPeriod.firstDate),
          lastDate: formatCruxDate(record.collectionPeriod.lastDate),
        }
      : null,
  };
}

export function shapeCruxHistory(record: CruxHistoryRecord): CruxWeeklyRow[] {
  const p75At = (wireKey: string, index: number) =>
    toNumber(
      record.metrics?.[wireKey]?.percentilesTimeseries?.p75s?.[index] ?? null,
    );
  return (record.collectionPeriods ?? []).map((period, index) => ({
    weekEnd: formatCruxDate(period.lastDate),
    lcpMs: p75At(METRIC_KEYS.lcpMs, index),
    inpMs: p75At(METRIC_KEYS.inpMs, index),
    cls: p75At(METRIC_KEYS.cls, index),
  }));
}
