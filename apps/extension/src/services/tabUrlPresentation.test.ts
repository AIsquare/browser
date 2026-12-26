import { describe, expect, it } from 'vitest';
import { getTabUrlPreview } from './tabUrlPresentation';

describe('getTabUrlPreview', () => {
  it('keeps the video ID in YouTube watch previews', () => {
    expect(
      getTabUrlPreview('https://www.youtube.com/watch?v=abc123&t=45'),
    ).toBe('www.youtube.com/watch?v=abc123');
  });

  it('omits unrelated query parameters from other URL previews', () => {
    expect(
      getTabUrlPreview('https://docs.example.org/guide?utm_source=mail'),
    ).toBe('docs.example.org/guide');
  });
});
