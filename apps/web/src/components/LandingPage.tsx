import React from 'react';

interface LandingPageProps {
  onOpenDemo: (sampleId: string) => void;
  onStartWithKey: () => void;
  demoVideoUrl?: string;
}

interface SampleItem {
  id: string;
  title: string;
  subtitle: string;
}

const STEPS = [
  {
    number: '01',
    title: 'Discover & Skim',
    description: 'Discover relevant sources and explore concise, readable snapshots.',
  },
  {
    number: '02',
    title: 'Synthesize a Brief',
    description: 'Synthesize multiple sources into a structured, source-backed research brief.',
  },
  {
    number: '03',
    title: 'Listen & Ask',
    description: 'Generate an on-demand two-host podcast and ask questions as you listen (live Q&A requires a connected key).',
  },
];

const SAMPLES: SampleItem[] = [
  {
    id: 'kv_cache_01',
    title: 'KV Cache',
    subtitle: 'Pre-generated brief + free audio playback',
  },
];

function getYouTubeEmbedUrl(url: string): string | null {
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.hostname.includes('youtu.be')) {
      const id = parsed.pathname.replace('/', '');
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (parsed.hostname.includes('youtube.com')) {
      if (parsed.pathname.startsWith('/embed/')) return parsed.toString();
      const id = parsed.searchParams.get('v');
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
  } catch {
    return null;
  }
  return null;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onOpenDemo,
  onStartWithKey,
  demoVideoUrl,
}) => {
  const youtubeEmbedUrl = demoVideoUrl ? getYouTubeEmbedUrl(demoVideoUrl) : null;

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <span className="text-sm font-semibold tracking-tight text-white">Research Deck</span>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => onOpenDemo(SAMPLES[0].id)} className="text-sm text-neutral-300 transition hover:text-white">
            Demo
          </button>
          <button type="button" onClick={onStartWithKey} className="rounded-lg bg-white px-3.5 py-1.5 text-sm font-medium text-neutral-950 transition hover:bg-neutral-200">
            Start with Your Keys
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 pb-20 pt-14 md:pt-20">
        <section className="max-w-3xl">
          <h1 className="text-4xl font-semibold tracking-tight text-white md:text-5xl md:leading-[1.12]">
            Read less noise. Understand hard topics—and ask the hosts as you listen.
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-neutral-400 md:text-lg">
            Discover relevant sources, skim concise snapshots, synthesize a source-backed research brief, and turn it into an on-demand two-host podcast.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => onOpenDemo(SAMPLES[0].id)} className="rounded-lg bg-white px-5 py-2.5 text-sm font-medium text-neutral-950 transition hover:bg-neutral-200">
              Try a Live Demo
            </button>
            <button type="button" onClick={onStartWithKey} className="rounded-lg border border-neutral-700 px-5 py-2.5 text-sm font-medium text-neutral-200 transition hover:border-neutral-500 hover:text-white">
              Start with Your Keys
            </button>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            No sign-up or API key required to play pre-generated demos. Live AI Q&amp;A and new topics require connected keys.
          </p>
        </section>

        <section className="mt-16 space-y-4">
          {demoVideoUrl && (
            <div className="overflow-hidden rounded-2xl border border-neutral-800 bg-black">
              {youtubeEmbedUrl ? (
                <iframe src={youtubeEmbedUrl} title="Research Deck demo video" className="aspect-video w-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
              ) : (
                <video src={demoVideoUrl} controls playsInline preload="metadata" className="aspect-video w-full object-cover" />
              )}
            </div>
          )}

          <div className="flex flex-col items-start justify-between gap-5 rounded-2xl border border-neutral-800 bg-neutral-900/60 p-6 md:flex-row md:items-center md:p-8">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-neutral-500">Pre-generated sample</p>
              <h2 className="mt-1.5 text-lg font-medium text-white">Explore a real episode with no API key.</h2>
              <p className="mt-1 text-xs text-neutral-400">Audio playback is free and uses zero inference.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              {SAMPLES.map((sample) => (
                <button key={sample.id} type="button" onClick={() => onOpenDemo(sample.id)} className="rounded-xl border border-neutral-700 bg-neutral-950 px-4 py-3 text-left transition hover:border-neutral-500">
                  <div className="text-sm font-medium text-white">{sample.title}</div>
                  <div className="mt-0.5 text-xs text-neutral-400">{sample.subtitle}</div>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="mt-16 grid gap-8 border-t border-neutral-800 pt-12 md:grid-cols-3">
          {STEPS.map((step) => (
            <div key={step.number}>
              <span className="font-mono text-xs text-neutral-500">{step.number}</span>
              <h3 className="mt-2 text-base font-medium text-white">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-neutral-400">{step.description}</p>
            </div>
          ))}
        </section>

        <section className="mt-16 rounded-2xl border border-neutral-800 bg-neutral-900/50 p-6 md:p-8">
          <h2 className="text-base font-medium text-white">How access works</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-neutral-400">
            Public demos are free to read and play. To run new research jobs, provide your own Together AI key (synthesis) and TypeSafe Jev key (source curation). Keys are held in browser memory for your current session, sent over HTTPS to execute the request you trigger, and discarded after your job finishes—they are never saved permanently in our database. Live voice generation and Q&amp;A via Cartesia require separate voice credentials. <span className="text-neutral-300">Managed credits coming soon.</span>
          </p>
        </section>
      </main>
    </div>
  );
};
