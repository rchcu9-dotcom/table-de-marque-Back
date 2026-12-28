/** Une seule ligne, bornée : les messages de Prisma sont longs et citent la requête. */
export function decrireErreur(err: unknown): string {
  if (!(err instanceof Error)) return 'erreur inconnue';
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string') return `${err.name} ${code}`;
  return err.message.trim().split('\n').pop()?.slice(0, 200) ?? err.name;
}
