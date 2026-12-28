import { Injectable } from '@nestjs/common';
import { normalizeKey } from '@/infrastructure/persistence/mysql/mysql-utils';
import { PrismaEquipesReader } from '../../infrastructure/prisma-equipes.reader';

/** « A1 », « D4 » : place de poule pas encore attribuée à une équipe. */
const PLACE_NON_ATTRIBUEE = /^[a-z]\d{1,2}$/i;

/**
 * Pour le public, l'identifiant d'une équipe est son NOM (GET /equipes) ; les appels
 * utilisent ta_equipes.ID. Même comparaison que GET /equipes/:id.
 */
@Injectable()
export class IdentiteEquipeService {
  constructor(private readonly reader: PrismaEquipesReader) {}

  async versNumero(nom: string): Promise<number | null> {
    const cle = normalizeKey(nom);
    if (!cle || PLACE_NON_ATTRIBUEE.test(cle)) return null;
    const [publics, equipes] = await Promise.all([
      this.reader.nomsPublics(),
      this.reader.equipes(),
    ]);
    const existe = new Set(equipes.map((e) => e.id));
    const trouvee =
      publics.find((p) => normalizeKey(p.nom) === cle && existe.has(p.id)) ??
      equipes.find((e) => normalizeKey(e.nom) === cle);
    return trouvee?.id ?? null;
  }

  /** Nom actuel, tel que GET /equipes le renvoie. null si l'équipe a disparu. */
  async versNom(id: number): Promise<string | null> {
    const equipes = await this.reader.equipes();
    const equipe = equipes.find((e) => e.id === id);
    if (!equipe) return null;
    const publics = await this.reader.nomsPublics();
    return publics.find((p) => p.id === id)?.nom ?? equipe.nom;
  }
}
