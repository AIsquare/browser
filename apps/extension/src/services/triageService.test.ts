import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InventoryTab, TriageResult } from '../types';
import { API_BASE_URL, triageSelectedTabs } from './triageService';

const fetchMock = vi.fn();

const tab: InventoryTab = {
  tabId: 7,
  windowId: 2,
  url: 'https://example.org/research?utm_source=deck',
  normalizedUrl: 'https://example.org/research',
  origin: 'https://example.org',
  title: 'Research overview',
  pinned: true,
  active: false,
  discarded: false,
  capturedAt: '2026-12-26T00:00:00.000Z',
  sourceType: 'web_article',
};

const result: TriageResult = {
  triage_id: 'triage-1',
  tab_intents: [
    { tab_id: 7, intent: 'research', source_type: 'web_article' },
  ],
  clusters: [],
  entertainment_tab_ids: [],
  utility_tab_ids: [],
  duplicate_groups: [],
  unclustered_tab_ids: [7],
  stats: {
    tab_count: 1,
    batch_count: 1,
    classified_count: 1,
    cluster_count: 0,
    exact_duplicate_group_count: 0,
    semantic_duplicate_group_count: 0,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
});

describe('triageSelectedTabs', () => {
  it('sends selected metadata to the Express gateway and returns clusters', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => result,
    });

    await expect(triageSelectedTabs([tab])).resolves.toEqual(result);
    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE_URL}/api/extension/triage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tabs: [
            {
              tab_id: 7,
              window_id: 2,
              url: tab.url,
              normalized_url: tab.normalizedUrl,
              title: tab.title,
              source_type: tab.sourceType,
              pinned: true,
              active: false,
            },
          ],
        }),
      },
    );
  });

  it('surfaces local backend errors clearly', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({
        error: 'Research backend is unavailable for browser tab triage',
      }),
    });
    await expect(triageSelectedTabs([tab])).rejects.toThrow(
      'Research backend is unavailable for browser tab triage',
    );
  });

  it('does not make a network request for an empty selection', async () => {
    await expect(triageSelectedTabs([])).rejects.toThrow(
      'Select at least one tab',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
