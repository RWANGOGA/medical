import { kampalaDate } from "../../utils/dates";
import type { SelectOption } from "../../components/select";

export type PeriodKey = "this_month" | "last_month" | "3m" | "6m" | "12m" | "this_year" | "last_year" | "all";

export const PERIOD_OPTIONS: SelectOption<PeriodKey>[] = [
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "3m", label: "Last 3 months", description: "This month and the two before" },
  { value: "6m", label: "Last 6 months" },
  { value: "12m", label: "Last 12 months" },
  { value: "this_year", label: "This year" },
  { value: "last_year", label: "Last year" },
  { value: "all", label: "All time", description: "Since 2015" },
];

const pad = (n: number) => String(n).padStart(2, "0");
function monthStart(y: number, m: number) {
  // m is 1-based and may be <= 0
  const yy = y + Math.floor((m - 1) / 12);
  const mm = ((m - 1) % 12 + 12) % 12 + 1;
  return `${yy}-${pad(mm)}-01`;
}
function lastDayOf(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Inclusive YYYY-MM-DD range for a preset, in Uganda time. */
export function periodRange(key: PeriodKey, today = kampalaDate()): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number);
  switch (key) {
    case "this_month": return { from: monthStart(y, m), to: today };
    case "last_month": {
      const from = monthStart(y, m - 1);
      const [fy, fm] = from.split("-").map(Number);
      return { from, to: lastDayOf(fy, fm) };
    }
    case "3m": return { from: monthStart(y, m - 2), to: today };
    case "6m": return { from: monthStart(y, m - 5), to: today };
    case "12m": return { from: monthStart(y, m - 11), to: today };
    case "this_year": return { from: `${y}-01-01`, to: today };
    case "last_year": return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    default: return { from: "2015-01-01", to: today };
  }
}

export function periodLabel(from: string, to: string): string {
  const f = new Date(`${from}T00:00:00Z`), t = new Date(`${to}T00:00:00Z`);
  const fmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return `${fmt(f)} – ${fmt(t)}`;
}
