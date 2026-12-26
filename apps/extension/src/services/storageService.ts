import type { CaptureSession } from '../types';

const ACTIVE_CAPTURE_SESSION_KEY = 'activeCaptureSession';

export async function saveCaptureSession(
  session: CaptureSession,
): Promise<void> {
  await chrome.storage.local.set({
    [ACTIVE_CAPTURE_SESSION_KEY]: session,
  });
}

export async function loadCaptureSession(): Promise<CaptureSession | null> {
  const result = await chrome.storage.local.get(ACTIVE_CAPTURE_SESSION_KEY);
  const session = result[ACTIVE_CAPTURE_SESSION_KEY] as
    | CaptureSession
    | undefined;
  return session ?? null;
}

export async function clearCaptureSession(): Promise<void> {
  await chrome.storage.local.remove(ACTIVE_CAPTURE_SESSION_KEY);
}
