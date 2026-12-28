/**
 * Format texte legacy des temps de `ta_joueurs` (`TEMPS_*`, `GARDIEN_TEMPS_*`) :
 * `h:mm:ss:mmm`, ex. `0:00:14:660`. Les colonnes `TIME_*` portent les ms.
 */

export function parseTempsMs(s: string | null | undefined): number {
  if (!s || s === '0:00:00:000') return 0;
  const parts = s.split(':');
  if (parts.length !== 4) return 0;
  const [h, m, sec, ms] = parts.map(Number);
  if ([h, m, sec, ms].some((n) => !Number.isFinite(n))) return 0;
  return h * 3_600_000 + m * 60_000 + sec * 1_000 + ms;
}

export function formatTempsTa(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const h = Math.floor(total / 3_600_000);
  const m = Math.floor((total % 3_600_000) / 60_000);
  const s = Math.floor((total % 60_000) / 1_000);
  const milli = total % 1_000;
  const pad = (n: number, w: number) => String(n).padStart(w, '0');
  return `${h}:${pad(m, 2)}:${pad(s, 2)}:${pad(milli, 3)}`;
}
