// 'G' (Gardien) ajouté par la spec cloture-1 (J7) : le challenge gardien lit POSITION = 'G'.
export const POSTES_JOUEUR = ['D', 'DEF', 'ATT', 'G'] as const;

export type PosteJoueur = (typeof POSTES_JOUEUR)[number];
