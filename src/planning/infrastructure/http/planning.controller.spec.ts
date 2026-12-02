import { ForbiddenException, RequestMethod } from '@nestjs/common';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { PlanningController } from './planning.controller';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';

/** Spec planning-violations-4 (J6) : routes d'ajustement d'une activité et d'annulation. */

function makeController() {
  const ajusterActivite = { execute: jest.fn().mockReturnValue({ id: 'sim-1', ajuste: true }) };
  const annuler = { execute: jest.fn().mockReturnValue({ id: 'sim-1', restauree: true }) };
  const suggestions = { execute: jest.fn().mockReturnValue([{ id: 'a:3:ref:11:-35' }]) };
  const replacer = {
    execute: jest.fn().mockResolvedValue({ applique: true, message: 'ok', simulation: { id: 'sim-1' } }),
  };
  const controller = new PlanningController(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    ajusterActivite as any,
    annuler as any,
    suggestions as any,
    replacer as any,
  );
  return { controller, ajusterActivite, annuler, suggestions, replacer };
}

const route = (methode: keyof PlanningController) => {
  const handler = PlanningController.prototype[methode] as unknown as object;
  return {
    path: Reflect.getMetadata(PATH_METADATA, handler),
    method: Reflect.getMetadata(METHOD_METADATA, handler),
    httpCode: Reflect.getMetadata(HTTP_CODE_METADATA, handler),
  };
};

describe('PlanningController — ajustements depuis l’écran', () => {
  const envAvant = process.env.API_READ_ONLY;
  afterEach(() => {
    if (envAvant === undefined) delete process.env.API_READ_ONLY;
    else process.env.API_READ_ONLY = envAvant;
  });

  it('routes : PATCH activites/:creneauId/:equipeRef et POST annuler-ajustement (200)', () => {
    expect(route('ajusterActivite')).toEqual({
      path: ':editionId/simulation/:id/activites/:creneauId/:equipeRef',
      method: RequestMethod.PATCH,
      httpCode: undefined,
    });
    expect(route('annulerAjustement')).toEqual({
      path: ':editionId/simulation/:id/annuler-ajustement',
      method: RequestMethod.POST,
      httpCode: 200,
    });
  });

  it('réservées à l’organisateur (rôle de la classe), comme la route des matchs', () => {
    expect(Reflect.getMetadata(ROLES_KEY, PlanningController)).toEqual(['ORGANISATEUR']);
  });

  it('ajusterActivite délègue au use case avec la ref décodée et le DTO', () => {
    const { controller, ajusterActivite } = makeController();
    const dto = { debut: new Date('2026-05-23T08:40:00.000Z') };

    const result = controller.ajusterActivite(1, 'sim-1', 3, 'placeholder:groupe-12-rang-1', dto);

    expect(ajusterActivite.execute).toHaveBeenCalledWith(1, 'sim-1', 3, 'placeholder:groupe-12-rang-1', dto);
    expect(result).toEqual({ id: 'sim-1', ajuste: true });
  });

  it('annulerAjustement délègue au use case', () => {
    const { controller, annuler } = makeController();

    expect(controller.annulerAjustement(1, 'sim-1')).toEqual({ id: 'sim-1', restauree: true });
    expect(annuler.execute).toHaveBeenCalledWith(1, 'sim-1');
  });

  it('même verrou que la route des matchs : API en lecture seule → 403, use cases non appelés', () => {
    process.env.API_READ_ONLY = 'true';
    const { controller, ajusterActivite, annuler } = makeController();

    expect(() => controller.ajusterActivite(1, 'sim-1', 3, 'ref:1', { debut: new Date() })).toThrow(
      ForbiddenException,
    );
    expect(() => controller.annulerAjustement(1, 'sim-1')).toThrow(ForbiddenException);
    expect(ajusterActivite.execute).not.toHaveBeenCalled();
    expect(annuler.execute).not.toHaveBeenCalled();
  });
});

/** Spec planning-violations-5 (K9) : suggestions et replacement des activités. */
describe('PlanningController — suggestions de correction et replacement', () => {
  const envAvant = process.env.API_READ_ONLY;
  afterEach(() => {
    if (envAvant === undefined) delete process.env.API_READ_ONLY;
    else process.env.API_READ_ONLY = envAvant;
  });

  it('routes : GET …/violations/:violationId/suggestions et POST …/replacer-activites (200)', () => {
    expect(route('suggestions')).toEqual({
      path: ':editionId/simulation/:id/violations/:violationId/suggestions',
      method: RequestMethod.GET,
      httpCode: undefined,
    });
    expect(route('replacerActivites')).toEqual({
      path: ':editionId/simulation/:id/equipes/:equipeRef/replacer-activites',
      method: RequestMethod.POST,
      httpCode: 200,
    });
  });

  it('suggestions délègue au use case avec l’id de violation tel quel', () => {
    const { controller, suggestions } = makeController();
    const id = 'DELAI:ref:11:a:3:ref:11+m:14';

    expect(controller.suggestions(1, 'sim-1', id)).toEqual([{ id: 'a:3:ref:11:-35' }]);
    expect(suggestions.execute).toHaveBeenCalledWith(1, 'sim-1', id);
  });

  it('replacerActivites délègue au use case avec la ref et le jour', async () => {
    const { controller, replacer } = makeController();

    await expect(controller.replacerActivites(1, 'sim-1', 'ref:11', 2)).resolves.toMatchObject({ applique: true });
    expect(replacer.execute).toHaveBeenCalledWith(1, 'sim-1', 'ref:11', 2);
  });

  it('API en lecture seule : le POST est refusé (403), le GET reste servi (aucune écriture)', () => {
    process.env.API_READ_ONLY = 'true';
    const { controller, suggestions, replacer } = makeController();

    expect(() => controller.replacerActivites(1, 'sim-1', 'ref:11', 1)).toThrow(ForbiddenException);
    expect(replacer.execute).not.toHaveBeenCalled();
    expect(controller.suggestions(1, 'sim-1', 'DELAI:x')).toEqual([{ id: 'a:3:ref:11:-35' }]);
    expect(suggestions.execute).toHaveBeenCalledTimes(1);
  });
});

/** Spec planning-import-export-simulation-json (§4, CA6). */
describe('PlanningController — export JSON et import', () => {
  const envAvant = process.env.API_READ_ONLY;
  afterEach(() => {
    if (envAvant === undefined) delete process.env.API_READ_ONLY;
    else process.env.API_READ_ONLY = envAvant;
  });

  function makeControllerImport() {
    const exporter = {
      executeJson: jest.fn().mockReturnValue({ simulationIdOrigine: 'sim-1', matches: [] }),
    };
    const importer = { execute: jest.fn().mockResolvedValue({ id: 'sim-2' }) };
    const controller = new PlanningController(
      {} as any,
      exporter as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      importer as any,
    );
    return { controller, exporter, importer };
  }

  it('routes : GET export-json et POST importer (200)', () => {
    expect(route('exporterJson')).toEqual({
      path: ':editionId/simulation/:id/export-json',
      method: RequestMethod.GET,
      httpCode: undefined,
    });
    expect(route('importer')).toEqual({
      path: ':editionId/simulation/importer',
      method: RequestMethod.POST,
      httpCode: 200,
    });
  });

  it('export JSON : fichier en pièce jointe nommé d’après la simulation', () => {
    const { controller, exporter } = makeControllerImport();
    const res = { setHeader: jest.fn() };
    expect(controller.exporterJson(2, 'sim-1', res as any)).toEqual({
      simulationIdOrigine: 'sim-1',
      matches: [],
    });
    expect(exporter.executeJson).toHaveBeenCalledWith(2, 'sim-1');
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="planning-simulation-sim-1.json"',
    );
  });

  it('import : délègue le corps brut au use case', async () => {
    const { controller, importer } = makeControllerImport();
    const corps = { format: 'rchc-planning-simulation' };
    await expect(controller.importer(2, corps)).resolves.toEqual({ id: 'sim-2' });
    expect(importer.execute).toHaveBeenCalledWith(2, corps);
  });

  it('import refusé quand l’API est en lecture seule', () => {
    process.env.API_READ_ONLY = 'true';
    const { controller, importer } = makeControllerImport();
    expect(() => controller.importer(2, {})).toThrow(ForbiddenException);
    expect(importer.execute).not.toHaveBeenCalled();
  });
});
