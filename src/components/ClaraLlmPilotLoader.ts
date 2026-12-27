import { lazy } from 'react';

export const LazyClaraLlmPilotPanel = lazy(() =>
  import('./ClaraLlmPilotPanel').then((mod) => ({
    default: mod.ClaraLlmPilotPanel,
  })),
);
