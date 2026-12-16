/** Date helpers in Uganda time (toISOString() gives the UTC day, wrong 00:00–03:00 EAT). */

export function kampalaDate(offsetDays = 0): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Kampala", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(Date.now() + offsetDays * 86400000));
}

/** Error message for a YYYY-MM-DD that must be real and not in the future. */
export function pastDateProblem(v: string, opts: { earliest?: string } = {}): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return "Use the format YYYY-MM-DD";
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return "This date does not exist";
  if (v > kampalaDate()) return "Cannot be in the future";
  if (v < (opts.earliest ?? "1900-01-01")) return "Check the year";
  return null;
}

export function ageFromDob(dob: string, on: string = kampalaDate()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [y, m, d] = dob.split("-").map(Number);
  const [Y, M, D] = on.split("-").map(Number);
  let age = Y - y - (M < m || (M === m && D < d) ? 1 : 0);
  return age < 0 ? null : age;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86400000);
}
