import { Logger } from '@nestjs/common';

/**
 * Lectures tolérantes à l'absence d'une table additive pas encore migrée en prod
 * (spec tournoi-5v5-selon-formule-sportive, Arch §6 : `planning_match_groupes`).
 * Prisma : P2021 (modèle) ; SQL brut : P2010 + erreur MySQL 1146 « doesn't exist ».
 */
export function estTableAbsente(error: unknown, table: string): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { code?: unknown; message?: unknown; meta?: unknown };
  const message = `${String(e.message ?? '')} ${JSON.stringify(e.meta ?? '')}`;
  if (!message.toLowerCase().includes(table.toLowerCase())) return false;
  return (
    e.code === 'P2021' || /1146|doesn't exist|does not exist/i.test(message)
  );
}

const dejaSignalees = new Set<string>();

/** Exécute `lecture` ; table absente ⇒ `repli` (avertissement journalisé une seule fois par table). */
export async function lireSiTablePresente<T>(
  table: string,
  lecture: () => Promise<T>,
  repli: T,
): Promise<T> {
  try {
    return await lecture();
  } catch (error) {
    if (!estTableAbsente(error, table)) throw error;
    if (!dejaSignalees.has(table)) {
      dejaSignalees.add(table);
      new Logger('TableAbsente').warn(
        `Table ${table} absente : lecture ignorée (repli legacy). Migration à appliquer.`,
      );
    }
    return repli;
  }
}
