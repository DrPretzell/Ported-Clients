export function bytes(value: number | null | undefined, precision = 1): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** exponent).toFixed(exponent === 0 ? 0 : precision)} ${units[exponent]}`;
}

export function number(value: number | null | undefined): string {
  return new Intl.NumberFormat(undefined).format(Number(value ?? 0));
}

export function percent(done: number, total: number): number {
  if (!total) return 0;
  return Math.max(0, Math.min(100, (done / total) * 100));
}

export function shortDate(value: number | string | null | undefined): string {
  if (!value) return "never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "unknown";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function relativeDate(value: number | null | undefined): string {
  if (!value) return "never";
  const diff = Date.now() - Number(value);
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d ago`;
  return shortDate(value);
}

export function countdown(value: number | null | undefined): string {
  if (!value) return "";
  const diff = Math.max(0, Number(value) - Date.now());
  const minutes = Math.floor(diff / 60_000);
  if (minutes >= 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${minutes} min`;
}

export function initials(name: string): string {
  const clean = name.trim();
  if (!clean) return "?";
  return clean.slice(0, 1).toUpperCase();
}

export function titleCase(value: string): string {
  return value.replace(/(^|[\s_-])([a-z])/g, (_, prefix, letter) => `${prefix}${letter.toUpperCase()}`);
}

export function prettyUuid(uuid: string): string {
  const clean = uuid.replace(/-/g, "");
  if (clean.length !== 32) return uuid;
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}

export function hashPath(route: string): string {
  return `#/${route.replace(/^#?\/?/, "")}`;
}
