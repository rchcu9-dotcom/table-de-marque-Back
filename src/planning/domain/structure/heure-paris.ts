/**
 * Conversions instant → heure murale de Paris pour la structure publique du
 * tournoi (spec dans-le-planning-on-ne-voit-pas-les-challenges-ni-les-repas-).
 * Pures, sans dépendance d'infrastructure.
 */
const FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

type Parts = {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
};

function parts(date: Date): Parts {
  const out: Record<string, string> = {};
  for (const p of FORMAT.formatToParts(date)) out[p.type] = p.value;
  return out as Parts;
}

/** 'YYYY-MM-DD' du jour de Paris auquel appartient l'instant. */
export function dateParis(date: Date): string {
  const p = parts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

/** 'HH:mm' heure murale de Paris. */
export function heureParis(date: Date): string {
  const p = parts(date);
  return `${p.hour}:${p.minute}`;
}

/** ISO 8601 avec le décalage de Paris, ex. '2027-05-15T12:30:00+02:00' (même format que GET /matches). */
export function isoParis(date: Date): string {
  const p = parts(date);
  const murale = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  const decalageMin = Math.round((murale - date.getTime()) / 60_000);
  const signe = decalageMin >= 0 ? '+' : '-';
  const abs = Math.abs(decalageMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${signe}${hh}:${mm}`;
}

/**
 * Une colonne `@db.Date` arrive de Prisma à minuit UTC : on lit la date
 * calendaire telle quelle, sans conversion de fuseau.
 */
export function dateCalendaire(date: Date): string {
  return date.toISOString().slice(0, 10);
}
