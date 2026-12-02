import request from 'supertest';
import { ConflictException } from '@nestjs/common';
import { ClotureController } from '@/planning/infrastructure/http/cloture.controller';
import { EtatClotureService } from '@/planning/application/services/etat-cloture.service';
import { PublierPlanningUseCase } from '@/planning/application/use-cases/cloture/publier-planning.usecase';
import { DepublierPlanningUseCase } from '@/planning/application/use-cases/cloture/depublier-planning.usecase';
import { LancerTournoiUseCase } from '@/planning/application/use-cases/cloture/lancer-tournoi.usecase';
import {
  buildInscriptionTestApp,
  givenRole,
  type InscriptionTestApp,
} from './support/inscription-test-app';

/**
 * Routes de la check-list de clôture et du lancement (spec cloture-2) :
 * mêmes URL /inscription/editions/:id/…, servies par ClotureController (module
 * planning). Organisateur uniquement (CA8 : PUBLIC_ROUTES inchangé).
 */
describe('ClotureController (integration)', () => {
  let testApp: InscriptionTestApp;
  let etatCloture: { evaluer: jest.Mock };
  let publier: { execute: jest.Mock };
  let depublier: { execute: jest.Mock };
  let lancer: { execute: jest.Mock };

  beforeEach(async () => {
    etatCloture = { evaluer: jest.fn() };
    publier = { execute: jest.fn() };
    depublier = { execute: jest.fn() };
    lancer = { execute: jest.fn() };
    testApp = await buildInscriptionTestApp(
      [ClotureController],
      [
        { provide: EtatClotureService, useValue: etatCloture },
        { provide: PublierPlanningUseCase, useValue: publier },
        { provide: DepublierPlanningUseCase, useValue: depublier },
        { provide: LancerTournoiUseCase, useValue: lancer },
      ],
    );
  });

  afterEach(async () => {
    await testApp.app.close();
  });

  const ROUTES = [
    ['GET', '/inscription/editions/1/cloture', () => etatCloture.evaluer, 200],
    ['POST', '/inscription/editions/1/publier-planning', () => publier.execute, 201],
    ['POST', '/inscription/editions/1/depublier-planning', () => depublier.execute, 201],
    ['POST', '/inscription/editions/1/demarrer-tournoi', () => lancer.execute, 201],
  ] as const;

  const appel = (methode: string, url: string) => {
    const server = request(testApp.app.getHttpServer());
    return methode === 'GET' ? server.get(url) : server.post(url);
  };

  describe.each(ROUTES)('%s %s', (methode, url, useCase, statutOk) => {
    it('401 sans authentification, sans appeler le use case', async () => {
      await appel(methode, url).expect(401);
      expect(useCase()).not.toHaveBeenCalled();
    });

    it('403 pour un responsable d’équipe', async () => {
      givenRole(testApp.prisma, 'RESPONSABLE_EQUIPE');
      await appel(methode, url).set('Authorization', 'Bearer responsable-1').expect(403);
      expect(useCase()).not.toHaveBeenCalled();
    });

    it(`${statutOk} pour un organisateur`, async () => {
      givenRole(testApp.prisma, 'ORGANISATEUR');
      useCase().mockResolvedValue({ editionId: 1 });
      const res = await appel(methode, url).set('Authorization', 'Bearer organisateur-1').expect(statutOk);
      expect(res.body).toEqual({ editionId: 1 });
      expect(useCase().mock.calls[0][0]).toBe(1);
    });
  });

  it('publier : propage le 409 PUBLICATION_IMPOSSIBLE avec les lignes manquantes (CA3)', async () => {
    givenRole(testApp.prisma, 'ORGANISATEUR');
    publier.execute.mockRejectedValue(
      new ConflictException({
        statusCode: 409,
        code: 'PUBLICATION_IMPOSSIBLE',
        message: 'Publication impossible',
        details: { manquantes: ['PLANNING_CONFIRME'], etape: 'CLOTUREE' },
      }),
    );

    const res = await request(testApp.app.getHttpServer())
      .post('/inscription/editions/1/publier-planning')
      .set('Authorization', 'Bearer organisateur-1')
      .expect(409);

    expect(res.body).toMatchObject({
      code: 'PUBLICATION_IMPOSSIBLE',
      details: { manquantes: ['PLANNING_CONFIRME'] },
    });
  });

  it('demarrer-tournoi : propage le 409 PLANNING_NON_PUBLIE et son message (CA6)', async () => {
    givenRole(testApp.prisma, 'ORGANISATEUR');
    lancer.execute.mockRejectedValue(
      new ConflictException({
        statusCode: 409,
        code: 'PLANNING_NON_PUBLIE',
        message: "Publiez d'abord le planning.",
      }),
    );

    const res = await request(testApp.app.getHttpServer())
      .post('/inscription/editions/1/demarrer-tournoi')
      .set('Authorization', 'Bearer organisateur-1')
      .expect(409);

    expect(res.body.message).toBe("Publiez d'abord le planning.");
  });

  it('400 sur un id non numérique', async () => {
    givenRole(testApp.prisma, 'ORGANISATEUR');
    await request(testApp.app.getHttpServer())
      .get('/inscription/editions/abc/cloture')
      .set('Authorization', 'Bearer organisateur-1')
      .expect(400);
    expect(etatCloture.evaluer).not.toHaveBeenCalled();
  });
});
