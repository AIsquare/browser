import { describe, expect, it } from 'vitest';
import type { InventoryTab } from '../types';
import {
  countCollapsedDuplicates,
  groupExactDuplicates,
} from './dedupService';
import { normalizeUrl } from './tabInventoryService';

function makeTab(
  tabId: number,
  url: string,
  overrides: Partial<InventoryTab> = {},
): InventoryTab {
  return {
    tabId,
    windowId: 1,
    url,
    normalizedUrl: normalizeUrl(url),
    origin: new URL(url).origin,
    title: `Tab ${tabId}`,
    pinned: false,
    active: false,
    discarded: false,
    capturedAt: '2026-12-26T00:00:00.000Z',
    sourceType: 'web_article',
    ...overrides,
  };
}

describe('groupExactDuplicates', () => {
  it('groups equal normalized URLs across windows and prefers the active tab', () => {
    const tabs = [
      makeTab(1, 'https://example.com/article', {
        windowId: 1,
        discarded: true,
      }),
      makeTab(2, 'https://example.com/article', {
        windowId: 2,
        active: true,
      }),
      makeTab(3, 'https://example.com/other', {
        windowId: 2,
      }),
    ];

    const groups = groupExactDuplicates(tabs);

    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      canonicalTab: { tabId: 2 },
      duplicateTabs: [{ tabId: 1 }],
    });
    expect(countCollapsedDuplicates(groups)).toBe(1);
  });

  it('prefers a non-discarded tab when no duplicate is active', () => {
    const groups = groupExactDuplicates([
      makeTab(10, 'https://example.com/article', {
        windowId: 1,
        discarded: true,
      }),
      makeTab(11, 'https://example.com/article', {
        windowId: 3,
      }),
    ]);

    expect(groups[0].canonicalTab.tabId).toBe(11);
    expect(groups[0].duplicateTabs.map((tab) => tab.tabId)).toEqual([10]);
  });

  it('groups normalized YouTube URL variants as one video', () => {
    const groups = groupExactDuplicates([
      makeTab(20, 'https://youtu.be/video-7?si=share', {
      }),
      makeTab(21, 'https://m.youtube.com/watch?v=video-7&t=45', {
        active: true,
      }),
      makeTab(22, 'https://www.youtube.com/shorts/video-7', {
        windowId: 4,
      }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].canonicalTab.tabId).toBe(21);
    expect(groups[0].duplicateTabs.map((tab) => tab.tabId)).toEqual([20, 22]);
    expect(countCollapsedDuplicates(groups)).toBe(2);
  });

  it('groups tracking-parameter and section-fragment variants of a page', () => {
    const groups = groupExactDuplicates([
      makeTab(30, 'https://example.com/research?utm_source=mail#intro'),
      makeTab(31, 'https://example.com/research#conclusion', {
        windowId: 2,
      }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].duplicateTabs.map((tab) => tab.tabId)).toEqual([31]);
  });

  it('handles large inventories without truncating groups', () => {
    const tabs = Array.from({ length: 301 }, (_, index) =>
      makeTab(index, `https://example.com/page-${index}`),
    );

    expect(groupExactDuplicates(tabs)).toHaveLength(301);
  });
});
