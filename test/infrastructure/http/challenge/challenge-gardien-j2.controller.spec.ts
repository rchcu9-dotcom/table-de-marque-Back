import { PATH_METADATA } from '@nestjs/common/constants';
import { IS_PUBLIC_KEY } from '@/auth/decorators/public.decorator';
import { ChallengeController } from '@/infrastructure/http/challenge/challenge.controller';

// docs/specs/challenge-saisie-j2-gardiens-vitesse-et-mitraillette.md — routes publiques des gardiens (Arch A5).
describe('GET /challenge/gardien/*', () => {
  it.each([
    ['challengeGardienFinales', 'gardien/j2', 'finales'],
    ['challengeGardienJ3', 'gardien/j3', 'finales'],
    ['challengeMitraillette', 'gardien/mitraillette', 'mitraillette'],
  ] as const)('%s : route publique %s', async (methode, chemin, attendu) => {
    const uc = (nom: string) => ({ execute: jest.fn().mockResolvedValue(nom) });
    const autres = Array.from({ length: 7 }, () => ({}));
    const Ctor = ChallengeController as unknown as new (...a: unknown[]) => ChallengeController;
    const c = new Ctor(...autres, uc('finales'), uc('momentum'), uc('mitraillette'));
    await expect(c[methode]()).resolves.toBe(attendu);
    expect(Reflect.getMetadata(PATH_METADATA, ChallengeController.prototype[methode])).toBe(chemin);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, ChallengeController.prototype[methode])).toBe(true);
  });
});
