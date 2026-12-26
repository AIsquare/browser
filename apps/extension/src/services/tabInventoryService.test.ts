import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifySourceType,
  isInspectableTabUrl,
  normalizeUrl,
  scanOpenTabs,
} from './tabInventoryService';

const query = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('chrome', { tabs: { query } });
});

describe('tab inventory URL helpers', () => {
  it('removes tracking parameters, trailing slashes, and non-route fragments', () => {
    expect(
      normalizeUrl(
        'https://example.com/articles/?utm_source=newsletter&fbclid=abc&b=2&a=1#findings',
      ),
    ).toBe('https://example.com/articles?a=1&b=2');
    expect(normalizeUrl('https://example.com/?utm_medium=email#utm_campaign=x')).toBe(
      'https://example.com/',
    );
    expect(normalizeUrl('https://example.com/#/article/42')).toBe(
      'https://example.com/#/article/42',
    );
    expect(
      normalizeUrl(
        'https://example.com/article?ref=mail&ref_src=share&si=video',
      ),
    ).toBe('https://example.com/article');
  });

  it.each([
    'chrome://settings',
    'edge://extensions',
    'chrome-extension://abc/page.html',
    'about:blank',
    'devtools://devtools/bundled/inspector.html',
    'file:///C:/documents/paper.pdf',
    'view-source:https://example.com/',
    'data:text/plain,hello',
    'blob:https://example.com/abc',
  ])('filters non-inspectable URL %s', (url) => {
    expect(isInspectableTabUrl(url)).toBe(false);
  });

  it('keeps ordinary web URLs inspectable', () => {
    expect(isInspectableTabUrl('https://example.com/article')).toBe(true);
    expect(isInspectableTabUrl('http://localhost:3000/')).toBe(true);
  });

  it.each([
    ['https://www.youtube.com/watch?v=abc', 'youtube'],
    ['https://youtube.com/shorts/abc', 'youtube'],
    ['https://m.youtube.com/live/abc', 'youtube'],
    ['https://youtu.be/abc?t=30', 'youtube'],
    ['https://youtube.com/', 'app_utility'],
    ['https://www.youtube.com/results?search_query=research', 'app_utility'],
    ['https://www.youtube.com/feed/subscriptions', 'app_utility'],
    ['https://github.com/acme/research-deck', 'github_repo'],
    ['https://arxiv.org/abs/2401.12345', 'paper'],
    ['https://research.example.edu/files/paper.PDF', 'paper'],
    ['https://example.com/story', 'web_article'],
    ['https://chatgpt.com/', 'app_utility'],
    ['https://docs.google.com/document/d/123', 'app_utility'],
    ['https://www.google.com/search?q=research', 'app_utility'],
    ['https://www.google.co.uk/search?q=research', 'app_utility'],
    ['https://research.google.com/', 'web_article'],
    ['https://developers.google.com/search', 'web_article'],
    ['https://scholar.google.com/', 'web_article'],
    ['https://docs.python.org/3/library/', 'web_article'],
    ['https://cloud.example.com/', 'app_utility'],
    ['https://console.example.com/', 'app_utility'],
    ['https://dashboard.example.com/', 'app_utility'],
    ['https://play.example.com/', 'app_utility'],
    ['https://app.example.com/', 'app_utility'],
    ['https://billing.example.com/', 'app_utility'],
    ['https://auth.example.com/', 'app_utility'],
    ['https://accounts.example.com/', 'app_utility'],
    ['https://example.com/account/sign-in', 'app_utility'],
    ['https://example.com/signup', 'app_utility'],
    ['https://example.com/docs/auth-overview', 'app_utility'],
    ['https://mail.yahoo.com/', 'app_utility'],
    ['http://localhost:3000/', 'app_utility'],
  ] as const)('classifies %s as %s', (url, expected) => {
    expect(classifySourceType(url)).toBe(expected);
  });

  it.each([
    ['Sign in to Research Cloud', 'app_utility'],
    ['Log in to your account', 'app_utility'],
    ['Usage | Research Platform', 'app_utility'],
    ['Billing | Research Platform', 'app_utility'],
    ['A guide to billing APIs', 'web_article'],
  ] as const)('uses title prefix %s to classify a tab', (title, expected) => {
    expect(classifySourceType('https://example.com/account', title)).toBe(
      expected,
    );
  });

  it.each([
    [
      'https://youtu.be/abc123?si=share&t=54',
      'https://www.youtube.com/watch?v=abc123',
    ],
    [
      'https://m.youtube.com/watch?v=abc123&feature=share&pp=abc&t=54',
      'https://www.youtube.com/watch?v=abc123',
    ],
    [
      'https://www.youtube.com/shorts/abc123?si=share',
      'https://www.youtube.com/watch?v=abc123',
    ],
    [
      'https://www.youtube.com/live/abc123?feature=share',
      'https://www.youtube.com/watch?v=abc123',
    ],
  ])('canonicalizes video URL %s to %s', (input, expected) => {
    expect(normalizeUrl(input)).toBe(expected);
  });

  it('queries all tabs and maps inspectable tabs to inventory records', async () => {
    query.mockResolvedValue([
      {
        id: 11,
        windowId: 2,
        url: 'https://example.com/guide/?utm_source=tab',
        title: 'Guide',
        pinned: true,
        active: true,
        discarded: false,
        favIconUrl: 'https://example.com/favicon.ico',
      },
      {
        id: 12,
        windowId: 2,
        url: 'chrome://settings',
      },
      {
        id: 13,
        windowId: 3,
        pendingUrl: 'https://example.org/loading',
        title: 'Loading page',
      },
    ]);

    const tabs = await scanOpenTabs();

    expect(query).toHaveBeenCalledWith({});
    expect(tabs).toHaveLength(2);
    expect(tabs[0]).toMatchObject({
      tabId: 11,
      windowId: 2,
      url: 'https://example.com/guide/?utm_source=tab',
      normalizedUrl: 'https://example.com/guide',
      origin: 'https://example.com',
      title: 'Guide',
      favIconUrl: 'https://example.com/favicon.ico',
      pinned: true,
      active: true,
      discarded: false,
      sourceType: 'web_article',
    });
    expect(tabs[0].capturedAt).toEqual(expect.any(String));
    expect(tabs[1]).toMatchObject({
      tabId: 13,
      url: 'https://example.org/loading',
      origin: 'https://example.org',
      title: 'Loading page',
    });
  });
});
