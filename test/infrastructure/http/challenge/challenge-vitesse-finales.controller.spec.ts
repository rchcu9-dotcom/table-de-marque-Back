import { PATH_METADATA } from '@nestjs/common/constants';
import { IS_PUBLIC_KEY } from '@/auth/decorators/public.decorator';
import { ChallengeController } from '@/infrastructure/http/challenge/challenge.controller';

// docs/specs/challenge-saisie-j2-finales-vitesse-joueurs.md — renommage J3 → J2, ancien chemin en alias.
describe('GET /challenge/vitesse/j2 et son alias j3', () => {
  it.each([['challengeVitesseFinales', 'vitesse/j2'], ['challengeVitesseJ3', 'vitesse/j3']] as const)(
    '%s : route publique %s, même réponse',
    async (methode, chemin) => {
      const reponse = { slots: {} };
      const autres = Array.from({ length: 6 }, () => ({}));
      const Ctor = ChallengeController as unknown as new (...a: unknown[]) => ChallengeController;
      const c = new Ctor(...autres, { execute: jest.fn().mockResolvedValue(reponse) }, {}, {});
      await expect(c[methode]()).resolves.toBe(reponse);
      expect(Reflect.getMetadata(PATH_METADATA, ChallengeController.prototype[methode])).toBe(chemin);
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, ChallengeController.prototype[methode])).toBe(true);
    },
  );
});
