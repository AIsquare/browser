import type { InventoryTab, TriageResult } from '../types';

const configuredApiBaseUrl = import.meta.env.VITE_API_BASE_URL as
  | string
  | undefined;
export const API_BASE_URL = (
  configuredApiBaseUrl ?? 'http://localhost:3000'
).replace(/\/+$/, '');

export async function triageSelectedTabs(
  tabs: InventoryTab[],
): Promise<TriageResult> {
  if (tabs.length === 0) {
    throw new Error('Select at least one tab before organizing.');
  }

  const response = await fetch(`${API_BASE_URL}/api/extension/triage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tabs: tabs.map((tab) => ({
        tab_id: tab.tabId,
        window_id: tab.windowId,
        url: tab.url,
        normalized_url: tab.normalizedUrl,
        title: tab.title,
        source_type: tab.sourceType,
        pinned: tab.pinned,
        active: tab.active,
      })),
    }),
  });

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(
      response.ok
        ? 'The research backend returned an invalid triage response.'
        : `The research backend returned status ${response.status}.`,
    );
  }

  if (!response.ok) {
    const message =
      typeof payload === 'object' &&
      payload !== null &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : `The research backend returned status ${response.status}.`;
    throw new Error(message);
  }

  if (typeof payload !== 'object' || payload === null) {
    throw new Error('The research backend returned an incomplete triage result.');
  }
  const result = payload as Partial<TriageResult>;
  if (
    typeof result.triage_id !== 'string' ||
    !Array.isArray(result.clusters) ||
    !Array.isArray(result.duplicate_groups)
  ) {
    throw new Error('The research backend returned an incomplete triage result.');
  }
  return result as TriageResult;
}
