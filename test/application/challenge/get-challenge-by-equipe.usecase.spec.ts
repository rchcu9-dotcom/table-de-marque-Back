import { GetChallengeByEquipeUseCase } from '@/application/challenge/use-cases/get-challenge-by-equipe.usecase';
import { Atelier } from '@/domain/challenge/entities/atelier.entity';
import { AtelierRepository } from '@/domain/challenge/repositories/atelier.repository';
import { TentativeAtelier } from '@/domain/challenge/entities/tentative-atelier.entity';
import { TentativeAtelierRepository } from '@/domain/challenge/repositories/tentative-atelier.repository';
import { Joueur } from '@/domain/joueur/entities/joueur.entity';
import { JoueurRepository } from '@/domain/joueur/repositories/joueur.repository';
import { MySqlAtelierRepository } from '@/infrastructure/persistence/mysql/mysql-atelier.repository';

class FixedTentativeRepository extends TentativeAtelierRepository {
  constructor(private readonly items: TentativeAtelier[]) {
    super();
  }
  create(t: TentativeAtelier): Promise<TentativeAtelier> {
    return Promise.resolve(t);
  }
  findAll(): Promise<TentativeAtelier[]> {
    return Promise.resolve(this.items);
  }
  findByAtelier(atelierId: string): Promise<TentativeAtelier[]> {
    return Promise.resolve(this.items.filter((t) => t.atelierId === atelierId));
  }
  clear(): Promise<void> {
    return Promise.resolve();
  }
}

class FixedJoueurRepository extends JoueurRepository {
  constructor(private readonly items: Joueur[]) {
    super();
  }
  create(j: Joueur): Promise<Joueur> {
    return Promise.resolve(j);
  }
  findAll(): Promise<Joueur[]> {
    return Promise.resolve(this.items);
  }
  findById(id: string): Promise<Joueur | null> {
    return Promise.resolve(this.items.find((j) => j.id === id) ?? null);
  }
  findByEquipe(equipeId: string): Promise<Joueur[]> {
    return Promise.resolve(this.items.filter((j) => j.equipeId === equipeId));
  }
  update(j: Joueur): Promise<Joueur> {
    return Promise.resolve(j);
  }
  delete(): Promise<void> {
    return Promise.resolve();
  }
}

const DATE = new Date('2027-05-15T08:00:00Z');
const vitesse = (joueurId: string, tempsMs: number, atelierId = 'atelier-vitesse') =>
  new TentativeAtelier(`${joueurId}-${atelierId}`, atelierId, joueurId, 'vitesse', { type: 'vitesse', tempsMs }, DATE);
const tir = (joueurId: string, tirs: number[]) =>
  new TentativeAtelier(`${joueurId}-tir`, 'atelier-tir', joueurId, 'tir',
    { type: 'tir', tirs, totalPoints: tirs.reduce((a, b) => a + b, 0) }, DATE);

const alice = new Joueur('1', 'Rennes', 'Alice Martin', 10, 'Att');
const bob = new Joueur('2', 'Rennes', 'Bob Durand', 4, 'Def');
const gaby = new Joueur('3', 'Rennes', 'Gaby Leroy', 1, 'Gar');
const autre = new Joueur('9', 'Brest', 'Zoé Autre', 7, 'Att');
const EQUIPE = [alice, bob, gaby, autre];

const run = (tentatives: TentativeAtelier[], ateliers: AtelierRepository = new MySqlAtelierRepository()) =>
  new GetChallengeByEquipeUseCase(
    ateliers,
    new FixedTentativeRepository(tentatives),
    new FixedJoueurRepository(EQUIPE),
  ).execute('Rennes');

describe('GetChallengeByEquipeUseCase — nonSaisis', () => {
  it('équipe vierge : aucun résultat, tous les ateliers J1 du poste en « non saisi »', async () => {
    const res = await run([]);
    expect(res.jour1).toEqual([]);
    expect(res.jour3).toEqual([]);
    expect(res.autres).toEqual([]);
    expect(res.nonSaisis).toEqual([
      { joueurId: '1', joueurName: 'Alice Martin', atelierId: 'atelier-vitesse' },
      { joueurId: '1', joueurName: 'Alice Martin', atelierId: 'atelier-tir' },
      { joueurId: '1', joueurName: 'Alice Martin', atelierId: 'atelier-glisse' },
      { joueurId: '2', joueurName: 'Bob Durand', atelierId: 'atelier-vitesse' },
      { joueurId: '2', joueurName: 'Bob Durand', atelierId: 'atelier-tir' },
      { joueurId: '2', joueurName: 'Bob Durand', atelierId: 'atelier-glisse' },
      { joueurId: '3', joueurName: 'Gaby Leroy', atelierId: 'atelier-gardien-vitesse' },
      { joueurId: '3', joueurName: 'Gaby Leroy', atelierId: 'atelier-gardien-arret' },
    ]);
  });

  it('un atelier saisi sort de nonSaisis et apparaît dans jour1', async () => {
    const res = await run([
      vitesse('1', 7000),
      tir('2', [0, 0, 0]),
      vitesse('3', 8000, 'atelier-gardien-vitesse'),
    ]);
    expect(res.jour1.map((a) => [a.joueurId, a.atelierId])).toEqual([
      ['1', 'atelier-vitesse'],
      ['2', 'atelier-tir'],
      ['3', 'atelier-gardien-vitesse'],
    ]);
    expect(res.nonSaisis.map((n) => `${n.joueurId}:${n.atelierId}`)).toEqual([
      '1:atelier-tir',
      '1:atelier-glisse',
      '2:atelier-vitesse',
      '2:atelier-glisse',
      '3:atelier-gardien-arret',
    ]);
  });

  it('joueurs d’une autre équipe ignorés (résultats comme non saisis)', async () => {
    const res = await run([vitesse('9', 6000)]);
    expect(res.jour1).toEqual([]);
    expect(res.nonSaisis.some((n) => n.joueurId === '9')).toBe(false);
  });

  it('équipe entièrement passée : nonSaisis vide', async () => {
    const glisse = (id: string) =>
      new TentativeAtelier(`${id}-glisse`, 'atelier-glisse', id, 'glisse_crosse',
        { type: 'glisse_crosse', tempsMs: 20000, penalites: 0 }, DATE);
    const arret = new TentativeAtelier('3-arret', 'atelier-gardien-arret', '3', 'gardien_arret',
      { type: 'gardien_arret', tempsMs: 30000, nbButs: 2, tempsTotal: 40000 }, DATE);
    const res = await run([
      vitesse('1', 7000), tir('1', [1, 2, 3]), glisse('1'),
      vitesse('2', 7100), tir('2', [0, 1, 0]), glisse('2'),
      vitesse('3', 8000, 'atelier-gardien-vitesse'), arret,
    ]);
    expect(res.nonSaisis).toEqual([]);
    expect(res.jour1).toHaveLength(8);
  });

  it('garde la meilleure tentative par joueur et range les finales en jour3 (non concernées par nonSaisis)', async () => {
    const res = await run([
      vitesse('1', 7500),
      new TentativeAtelier('1-v2', 'atelier-vitesse', '1', 'vitesse', { type: 'vitesse', tempsMs: 7000 }, DATE),
      tir('2', [1, 0, 0]),
      new TentativeAtelier('2-t2', 'atelier-tir', '2', 'tir', { type: 'tir', tirs: [3, 3, 0], totalPoints: 6 }, DATE),
      vitesse('1', 6900, 'finale-vitesse-qf'),
    ]);
    const j1 = new Map(res.jour1.map((a) => [`${a.joueurId}:${a.atelierId}`, a.metrics]));
    expect(j1.get('1:atelier-vitesse')).toEqual({ type: 'vitesse', tempsMs: 7000 });
    expect(j1.get('2:atelier-tir')).toEqual({ type: 'tir', tirs: [3, 3, 0], totalPoints: 6 });
    expect(res.jour3.map((a) => a.atelierId)).toEqual(['finale-vitesse-qf']);
    expect(res.nonSaisis.some((n) => n.atelierId.startsWith('finale'))).toBe(false);
  });

  it('un atelier absent du référentiel n’est pas proposé en « non saisi »', async () => {
    class SansTir extends AtelierRepository {
      findAll(): Promise<Atelier[]> {
        return new MySqlAtelierRepository()
          .findAll()
          .then((all) => all.filter((a) => a.id !== 'atelier-tir'));
      }
      findById(id: string): Promise<Atelier | null> {
        return this.findAll().then((all) => all.find((a) => a.id === id) ?? null);
      }
      seed(): Promise<void> {
        return Promise.resolve();
      }
    }
    const res = await run([], new SansTir());
    expect(res.nonSaisis.some((n) => n.atelierId === 'atelier-tir')).toBe(false);
    expect(res.nonSaisis).toHaveLength(6);
  });
});
