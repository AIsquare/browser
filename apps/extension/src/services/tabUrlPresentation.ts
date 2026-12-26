export function getTabUrlPreview(input: string): string {
  const url = new URL(input);
  const isYouTubeWatch =
    ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(
      url.hostname.toLowerCase(),
    ) && url.pathname === '/watch';
  const videoId = isYouTubeWatch ? url.searchParams.get('v') : null;

  return `${url.hostname}${url.pathname}${
    videoId ? `?v=${encodeURIComponent(videoId)}` : ''
  }`;
}
