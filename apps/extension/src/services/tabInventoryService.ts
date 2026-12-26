import type { InventoryTab, SourceType } from '../types';

const TRACKING_PARAMETERS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  '_ga',
  'si',
  'ref',
  'ref_src',
]);

const APP_UTILITY_HOSTS = [
  'chatgpt.com',
  'chat.openai.com',
  'claude.ai',
  'gemini.google.com',
  'perplexity.ai',
  'copilot.microsoft.com',
  'mail.google.com',
  'gmail.com',
  'outlook.live.com',
  'outlook.office.com',
  'mail.yahoo.com',
  'proton.me',
  'protonmail.com',
  'fastmail.com',
  'docs.google.com',
  'drive.google.com',
  'notion.so',
  'notion.site',
  'slack.com',
  'teams.microsoft.com',
  'localhost',
  '127.0.0.1',
  '[::1]',
];

const SEARCH_HOSTS = [
  'bing.com',
  'duckduckgo.com',
  'search.yahoo.com',
  'ecosia.org',
  'baidu.com',
  'search.brave.com',
  'search.naver.com',
];

const PAPER_HOSTS = [
  'arxiv.org',
  'biorxiv.org',
  'medrxiv.org',
  'doi.org',
  'aclanthology.org',
  'openreview.net',
  'semanticscholar.org',
];

const GITHUB_NON_REPOSITORY_ROOTS = new Set([
  'features',
  'topics',
  'collections',
  'marketplace',
  'sponsors',
  'settings',
  'orgs',
  'login',
  'search',
  'explore',
  'notifications',
  'new',
]);

const APP_UTILITY_SUBDOMAIN_PREFIXES = [
  'cloud.',
  'console.',
  'dashboard.',
  'play.',
  'app.',
  'billing.',
  'auth.',
  'accounts.',
];

const APP_UTILITY_PATHS = [
  '/login',
  '/signin',
  '/sign-in',
  '/signup',
  '/auth',
  '/billing',
  '/usage',
  '/settings',
];

const APP_UTILITY_TITLE_PREFIXES = [
  'sign in',
  'log in',
  'usage |',
  'billing |',
];

function isHostOrSubdomain(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function isGoogleSearchHost(hostname: string): boolean {
  return /^(?:www\.)?google\.[a-z.]+$/.test(hostname);
}

export function isInspectableTabUrl(input: string): boolean {
  try {
    const protocol = new URL(input).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function isYouTubeHost(hostname: string): boolean {
  return (
    hostname === 'youtu.be' ||
    hostname === 'youtube.com' ||
    hostname.endsWith('.youtube.com')
  );
}

function getYouTubeVideoId(url: URL): string | null {
  const hostname = url.hostname.toLowerCase();
  const pathParts = url.pathname.split('/').filter(Boolean);

  if (hostname === 'youtu.be') {
    return pathParts[0] ?? null;
  }
  if (!isYouTubeHost(hostname)) {
    return null;
  }
  if (url.pathname === '/watch') {
    return url.searchParams.get('v') || null;
  }
  if (
    (pathParts[0] === 'shorts' || pathParts[0] === 'live') &&
    pathParts[1]
  ) {
    return pathParts[1];
  }
  return null;
}

export function normalizeUrl(input: string): string {
  const url = new URL(input);
  const youtubeVideoId = getYouTubeVideoId(url);
  if (youtubeVideoId) {
    const canonicalUrl = new URL('https://www.youtube.com/watch');
    canonicalUrl.searchParams.set('v', youtubeVideoId);
    return canonicalUrl.toString();
  }

  for (const parameter of [...url.searchParams.keys()]) {
    const normalizedName = parameter.toLowerCase();
    if (
      normalizedName.startsWith('utm_') ||
      TRACKING_PARAMETERS.has(normalizedName)
    ) {
      url.searchParams.delete(parameter);
    }
  }
  url.searchParams.sort();

  if (url.pathname !== '/') {
    url.pathname = url.pathname.replace(/\/+$/, '');
  }

  if (url.hash && !url.hash.startsWith('#/')) {
    url.hash = '';
  }

  return url.toString();
}

export function classifySourceType(input: string, title = ''): SourceType {
  const url = new URL(input);
  const hostname = url.hostname.toLowerCase();
  const pathParts = url.pathname.split('/').filter(Boolean);

  if (url.pathname.toLowerCase().endsWith('.pdf')) {
    return 'paper';
  }

  if (isYouTubeHost(hostname)) {
    return getYouTubeVideoId(url) ? 'youtube' : 'app_utility';
  }

  if (
    hostname === 'github.com' &&
    pathParts.length >= 2 &&
    !GITHUB_NON_REPOSITORY_ROOTS.has(pathParts[0].toLowerCase())
  ) {
    return 'github_repo';
  }

  if (PAPER_HOSTS.some((domain) => isHostOrSubdomain(hostname, domain))) {
    return 'paper';
  }

  const lowerPath = url.pathname.toLowerCase();
  const lowerTitle = title.trim().toLowerCase();
  const isAppUtility =
    APP_UTILITY_HOSTS.some((domain) => isHostOrSubdomain(hostname, domain)) ||
    SEARCH_HOSTS.some((domain) => isHostOrSubdomain(hostname, domain)) ||
    (isGoogleSearchHost(hostname) &&
      (url.pathname === '/' || url.pathname.startsWith('/search'))) ||
    (isHostOrSubdomain(hostname, 'kagi.com') &&
      url.pathname.startsWith('/search')) ||
    APP_UTILITY_SUBDOMAIN_PREFIXES.some((prefix) =>
      hostname.startsWith(prefix),
    ) ||
    APP_UTILITY_PATHS.some((path) => lowerPath.includes(path));

  if (
    isAppUtility ||
    APP_UTILITY_TITLE_PREFIXES.some((prefix) =>
      lowerTitle.startsWith(prefix),
    )
  ) {
    return 'app_utility';
  }

  return 'web_article';
}

export async function scanOpenTabs(): Promise<InventoryTab[]> {
  const chromeTabs = await chrome.tabs.query({});
  const capturedAt = new Date().toISOString();

  return chromeTabs.flatMap((tab) => {
    const tabUrl = tab.url || tab.pendingUrl;
    if (
      typeof tab.id !== 'number' ||
      typeof tab.windowId !== 'number' ||
      !tabUrl ||
      !isInspectableTabUrl(tabUrl)
    ) {
      return [];
    }

    const url = new URL(tabUrl);
    return [{
      tabId: tab.id,
      windowId: tab.windowId,
      url: tabUrl,
      normalizedUrl: normalizeUrl(tabUrl),
      origin: url.origin,
      title: tab.title ?? url.hostname,
      favIconUrl: tab.favIconUrl,
      pinned: tab.pinned ?? false,
      active: tab.active ?? false,
      discarded: tab.discarded ?? false,
      capturedAt,
      sourceType: classifySourceType(tabUrl, tab.title),
    }];
  });
}
