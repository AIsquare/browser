import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getOriginPermissionPattern,
  hasCollectionPermissions,
  requestOptionalPermission,
  requestCollectionPermissions,
  requestOriginPermission,
} from './permissionsService';

const contains = vi.fn();
const request = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('chrome', { permissions: { contains, request } });
});

describe('getOriginPermissionPattern', () => {
  it('formats an exact HTTPS hostname origin pattern', () => {
    expect(
      getOriginPermissionPattern('https://research.example.org/articles/one'),
    ).toBe('https://research.example.org/*');
  });

  it('preserves HTTP for local development origins', () => {
    expect(getOriginPermissionPattern('http://localhost:3000/path')).toBe(
      'http://localhost/*',
    );
  });

  it('rejects browser-internal schemes', () => {
    expect(() => getOriginPermissionPattern('chrome://settings')).toThrow(
      'Unsupported host permission scheme',
    );
  });

  it('requests only the selected site origin', async () => {
    request.mockResolvedValue(true);
    await expect(
      requestOriginPermission('https://news.example.org/article'),
    ).resolves.toBe(true);
    expect(request).toHaveBeenCalledWith({
      origins: ['https://news.example.org/*'],
    });
  });

  it('requests an optional capability only when called', async () => {
    request.mockResolvedValue(true);
    await expect(requestOptionalPermission('bookmarks')).resolves.toBe(true);
    expect(request).toHaveBeenCalledWith({ permissions: ['bookmarks'] });
    expect(contains).not.toHaveBeenCalled();
  });

  it('requests a deduplicated collection in one permissions call', async () => {
    request.mockResolvedValue(true);
    const urls = [
      'https://news.example.org/article',
      'https://news.example.org/another-article',
      'http://localhost:3000/local',
      new URL('https://papers.example.net/abs/42'),
    ];

    await expect(requestCollectionPermissions(urls)).resolves.toBe(true);

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith({
      permissions: ['scripting'],
      origins: [
        'https://news.example.org/*',
        'http://localhost/*',
        'https://papers.example.net/*',
      ],
    });
  });

  it('checks deduplicated collection origins and optional permissions together', async () => {
    contains.mockResolvedValue(true);

    await expect(
      hasCollectionPermissions(
        ['https://news.example.org/a', 'https://news.example.org/b'],
        ['bookmarks', 'scripting', 'bookmarks'],
      ),
    ).resolves.toBe(true);

    expect(contains).toHaveBeenCalledTimes(1);
    expect(contains).toHaveBeenCalledWith({
      permissions: ['bookmarks', 'scripting'],
      origins: ['https://news.example.org/*'],
    });
  });
});
