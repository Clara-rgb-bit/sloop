import type { ClaraLlmActivityState } from './claraLlm';

type ActivityListener = (activity: ClaraLlmActivityState) => void;

let currentActivity: ClaraLlmActivityState = { status: 'idle' };
const listeners = new Set<ActivityListener>();

export function isSameClaraLlmActivity(
  a: ClaraLlmActivityState,
  b: ClaraLlmActivityState,
): boolean {
  return a.status === b.status && a.bubbleText === b.bubbleText;
}

export function getClaraLlmActivity(): ClaraLlmActivityState {
  return currentActivity;
}

export function emitClaraLlmActivity(next: ClaraLlmActivityState): void {
  if (isSameClaraLlmActivity(currentActivity, next)) {
    return;
  }
  currentActivity = next;
  for (const listener of listeners) {
    listener(next);
  }
}

export function subscribeClaraLlmActivity(listener: ActivityListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
