export interface SessionState {
  timestamp: string;
  mode:
    | 'screen'
    | 'audio'
    | 'multimodal'
    | 'gesture'
    | 'browser'
    | 'browser_gesture'
    | 'browser_multimodal';
  targetUrl?: string;
  annotatedScreenshot?: string;
  viewportSize?: { width: number; height: number };
  domNodes?: Array<{ tag: string; text: string; rect: Record<string, number> }>;
  audioPath?: string;
  transcript?: string;
  annotations?: Array<{
    type: string;
    points: number[][];
    color: number[];
    label?: string;
  }>;
  screenSize?: { width: number; height: number };
}

let currentState: SessionState | null = null;
let resolveWait: ((state: SessionState) => void) | null = null;
let rejectWait: ((err: Error) => void) | null = null;

export function clearState(): void {
  currentState = null;
}

export function setState(state: SessionState): void {
  currentState = state;
  if (resolveWait) {
    resolveWait(state);
    resolveWait = null;
    rejectWait = null;
  }
}

export function getState(): SessionState | null {
  return currentState;
}

export function waitForState(timeoutMs = 30 * 60 * 1000): Promise<SessionState> {
  if (currentState) return Promise.resolve(currentState);

  return new Promise((resolve, reject) => {
    resolveWait = resolve;
    rejectWait = reject;

    const timer = setTimeout(() => {
      if (rejectWait) {
        rejectWait(new Error('Session timed out waiting for user submission'));
        resolveWait = null;
        rejectWait = null;
      }
    }, timeoutMs);

    const originalResolve = resolve;
    resolveWait = (state) => {
      clearTimeout(timer);
      originalResolve(state);
    };
  });
}

export function cancelWait(reason: string): void {
  if (rejectWait) {
    rejectWait(new Error(reason));
    resolveWait = null;
    rejectWait = null;
  }
}
