export const usd = (n: number | null | undefined, d = 0): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `$${(n / 1e3).toFixed(0)}k`;
  if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}k`;
  return `$${n.toFixed(d)}`;
};
export const pct = (p: number | null | undefined, d = 0): string =>
  p === null || p === undefined || !Number.isFinite(p) ? "n/a" : `${(p * 100).toFixed(d)}%`;
export const price = (n: number | null | undefined): string => {
  if (!n || !Number.isFinite(n)) return "n/a";
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n >= 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toPrecision(3)}`;
};
const etFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
const etDay = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" });
export const etTime = (unix: number): string => `${etFmt.format(new Date(unix * 1000))} ET`;
export const etDate = (unix: number): string => etDay.format(new Date(unix * 1000));
export const esc = (s: unknown): string =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
export const short = (s: string): string => (s.length > 12 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s);
export const num = (n: number): string => n.toLocaleString("en-US");
export const ageText = (hours: number): string => (hours < 48 ? `${Math.round(hours)}h` : `${(hours / 24).toFixed(1)}d`);
