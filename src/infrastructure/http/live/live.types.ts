export type LiveSourceState =
  | 'ok'
  | 'detection_error'
  | 'timeout'
  | 'quota_exceeded';

export type LiveMode = 'live' | 'fallback';

export type LiveStatusResponse = {
  isLive: boolean;
  mode: LiveMode;
  /** null : aucune chaîne configurée (lien public masqué, spec ux-etats-vides-et-microcopie R4). */
  channelUrl: string | null;
  liveVideoId: string | null;
  liveEmbedUrl: string | null;
  fallbackVideoId: string;
  fallbackEmbedUrl: string;
  updatedAt: string;
  nextRefreshInSec: number;
  sourceState: LiveSourceState;
};

export type LiveDetectionResult = {
  isLive: boolean;
  liveVideoId: string | null;
  sourceState: LiveSourceState;
};
