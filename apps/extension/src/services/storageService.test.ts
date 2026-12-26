import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CaptureSession } from '../types';
import {
  clearCaptureSession,
  loadCaptureSession,
  saveCaptureSession,
} from './storageService';

const storage = {
  get: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('chrome', { storage: { local: storage } });
});

describe('capture session storage', () => {
  const session: CaptureSession = {
    captureSessionId: 'session-1',
    capturedAt: '2026-12-25T00:00:00.000Z',
    tabs: [],
    selectedTabIds: [4, 8],
    triageResult: {
      triage_id: 'triage-1',
      tab_intents: [
        { tab_id: 4, intent: 'research', source_type: 'web_article' },
      ],
      clusters: [],
      entertainment_tab_ids: [],
      utility_tab_ids: [],
      duplicate_groups: [],
      unclustered_tab_ids: [4],
      stats: {
        tab_count: 1,
        batch_count: 1,
        classified_count: 1,
        cluster_count: 0,
        exact_duplicate_group_count: 0,
        semantic_duplicate_group_count: 0,
      },
    },
  };

  it('persists and restores the complete active session', async () => {
    storage.get.mockResolvedValue({ activeCaptureSession: session });
    await saveCaptureSession(session);

    expect(storage.set).toHaveBeenCalledWith({
      activeCaptureSession: session,
    });
    await expect(loadCaptureSession()).resolves.toEqual(session);
    expect(storage.get).toHaveBeenCalledWith('activeCaptureSession');
  });

  it('returns null when no session has been stored', async () => {
    storage.get.mockResolvedValue({});
    await expect(loadCaptureSession()).resolves.toBeNull();
  });

  it('removes the saved session when cleared', async () => {
    await clearCaptureSession();
    expect(storage.remove).toHaveBeenCalledWith('activeCaptureSession');
  });
});
