import React, { useEffect, useState } from 'react';

export interface LandingPageProps {
  onOpenDemo: (demoId: string) => void;
  onStartWithKey: () => void;
  demoVideoUrl?: string;
  demoPosterUrl?: string;
  hasConnectedKeys?: boolean;
}

const DEFAULT_DEMO_ID = 'kv_cache_01';

const WAVEFORM_BARS: readonly number[] = [
  24, 38, 52, 34, 68, 84, 62, 44, 76, 92, 58, 40, 72, 88, 64, 48, 36, 78, 96,
  70, 50, 42, 66, 82, 56, 38, 74, 90, 60, 46, 34, 62, 76, 52, 40, 68, 54, 36,
  48, 60, 42, 30, 38, 26,
];

const PLAYED_BAR_COUNT = 19;

export const LandingPage: React.FC<LandingPageProps> = ({
  onOpenDemo,
  onStartWithKey,
  demoVideoUrl,
  demoPosterUrl = '/demo-poster.png',
  hasConnectedKeys = false,
}) => {
  const [videoFailed, setVideoFailed] = useState(false);
  const [isKeyNoticeOpen, setIsKeyNoticeOpen] = useState(false);

  useEffect(() => {
    setVideoFailed(false);
  }, [demoVideoUrl]);

  useEffect(() => {
    if (!isKeyNoticeOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsKeyNoticeOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isKeyNoticeOpen]);

  const showVideo = Boolean(demoVideoUrl && demoVideoUrl.trim() && !videoFailed);

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-white text-zinc-900 flex flex-col font-sans antialiased selection:bg-zinc-900 selection:text-white">
      {/* Top Bar */}
      <header className="w-full border-b border-zinc-200/80 bg-white shrink-0">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
            <span
              className="w-6 h-6 rounded-md bg-zinc-900 text-white inline-flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <svg
                className="w-3.5 h-3.5"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <rect x="2" y="2.5" width="12" height="2.4" rx="0.8" fill="currentColor" />
                <rect
                  x="2"
                  y="6.8"
                  width="9.5"
                  height="2.4"
                  rx="0.8"
                  fill="currentColor"
                  fillOpacity="0.72"
                />
                <rect
                  x="2"
                  y="11.1"
                  width="6.5"
                  height="2.4"
                  rx="0.8"
                  fill="currentColor"
                  fillOpacity="0.45"
                />
              </svg>
            </span>
            <span className="text-[15px] font-semibold tracking-tight text-zinc-950">
              Research Deck
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenDemo(DEFAULT_DEMO_ID)}
              className="px-3 py-1.5 rounded-lg text-sm font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-2 cursor-pointer"
            >
              Demo
            </button>
            <button
              type="button"
              onClick={onStartWithKey}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-2 cursor-pointer ${
                hasConnectedKeys
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/70'
                  : 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50 hover:border-zinc-300'
              }`}
            >
              {hasConnectedKeys ? (
                <>
                  <svg
                    className="w-3.5 h-3.5 shrink-0"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M3.5 8.5L6.5 11.5L12.5 4.5"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>Keys Connected</span>
                </>
              ) : (
                <span>Use Your Keys</span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Two-Column Hero */}
      <main className="flex-1 flex items-center w-full">
        <div className="max-w-6xl w-full mx-auto px-6 py-10 lg:py-0 grid grid-cols-1 lg:grid-cols-[45fr_55fr] gap-10 lg:gap-12 items-center">
          {/* Left Column (~45%) */}
          <section className="flex flex-col items-start min-w-0">
            <h1 className="text-3xl sm:text-4xl lg:text-[2.3rem] xl:text-[2.55rem] font-semibold tracking-[-0.03em] leading-[1.12] text-zinc-950 [text-wrap:balance]">
              Read less noise. Understand hard topics and ask the hosts as you listen.
            </h1>

            <p className="mt-4 text-[15px] lg:text-base leading-relaxed text-zinc-600 max-w-lg">
              Discover relevant sources, skim clean snapshots, synthesize a source-backed brief,
              and listen to an interactive two-host podcast.
            </p>

            {/* 3 Compact Inline Step Pills in One Row */}
            <ol
              aria-label="Research Deck workflow"
              className="mt-6 flex flex-wrap sm:flex-nowrap items-center gap-1.5 text-xs"
            >
              <li className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-zinc-50 border border-zinc-200/90 text-zinc-800 font-medium whitespace-nowrap shrink-0">
                <span className="font-mono tabular-nums text-[11px] text-zinc-400">01</span>
                <span>Discover</span>
              </li>
              <li aria-hidden="true" className="text-zinc-300 select-none px-0.5">
                →
              </li>
              <li className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-zinc-50 border border-zinc-200/90 text-zinc-800 font-medium whitespace-nowrap shrink-0">
                <span className="font-mono tabular-nums text-[11px] text-zinc-400">02</span>
                <span>Brief</span>
              </li>
              <li aria-hidden="true" className="text-zinc-300 select-none px-0.5">
                →
              </li>
              <li className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-zinc-50 border border-zinc-200/90 text-zinc-800 font-medium whitespace-nowrap shrink-0">
                <span className="font-mono tabular-nums text-[11px] text-zinc-400">03</span>
                <span>Listen &amp; Ask</span>
              </li>
            </ol>

            {/* Primary & Secondary CTAs */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenDemo(DEFAULT_DEMO_ID)}
                className="px-5 py-2.5 rounded-lg bg-zinc-900 text-white text-sm font-medium hover:bg-zinc-800 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-2 cursor-pointer"
              >
                <span>Try Live Demo</span>
                <span aria-hidden="true" className="text-zinc-400">
                  →
                </span>
              </button>

              <button
                type="button"
                onClick={onStartWithKey}
                className="px-4 py-2.5 rounded-lg bg-white text-zinc-800 text-sm font-medium border border-zinc-200 hover:bg-zinc-50 hover:border-zinc-300 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-2 cursor-pointer"
              >
                Start with Your Keys
              </button>
            </div>

            {/* Subtle Key Handling Link */}
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setIsKeyNoticeOpen(true)}
                className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-800 transition-colors underline decoration-zinc-300 underline-offset-4 hover:decoration-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:rounded cursor-pointer"
              >
                <svg
                  className="w-3.5 h-3.5 text-zinc-400 shrink-0"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M4.5 7V5.25C4.5 3.455 5.955 2 7.75 2H8.25C10.045 2 11.5 3.455 11.5 5.25V7M3.75 7H12.25C12.94 7 13.5 7.56 13.5 8.25V12.75C13.5 13.44 12.94 14 12.25 14H3.75C3.06 14 2.5 13.44 2.5 12.75V8.25C2.5 7.56 3.06 7 3.75 7Z"
                    stroke="currentColor"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>How your keys are handled</span>
              </button>
            </div>
          </section>

          {/* Right Column (~55%): Elevated Product Preview Frame */}
          <section aria-label="KV Cache product preview" className="min-w-0 w-full">
            <div className="rounded-2xl border border-zinc-200/90 bg-zinc-50 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_18px_40px_-18px_rgba(24,24,27,0.12)] overflow-hidden flex flex-col">
              {/* Subtle Window Bar */}
              <div className="px-4 py-2.5 border-b border-zinc-200/80 bg-white flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 min-w-0 text-xs">
                  <span className="font-mono tabular-nums text-[11px] text-zinc-400 shrink-0">
                    kv_cache_01
                  </span>
                  <span className="text-zinc-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-medium text-zinc-700 truncate">
                    KV Cache &amp; Transformer Memory
                  </span>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-zinc-400 whitespace-nowrap shrink-0">
                  4 sources · 04:15
                </span>
              </div>

              {/* Media or Stateless Fallback Preview Card */}
              {showVideo ? (
                <div className="bg-zinc-100 w-full">
                  <video
                    src={demoVideoUrl}
                    poster={demoPosterUrl}
                    autoPlay
                    loop
                    muted
                    playsInline
                    onError={() => setVideoFailed(true)}
                    className="w-full aspect-[16/10] object-cover block"
                  />
                </div>
              ) : (
                <div className="flex flex-col">
                  {/* Brief Preview Surface */}
                  <div className="p-5 sm:p-6 bg-white space-y-4">
                    <div className="space-y-1.5">
                      <p className="text-xs text-zinc-500">
                        Structured brief <span aria-hidden="true">·</span> Source-backed synthesis
                      </p>
                      <h2 className="text-[17px] font-semibold tracking-tight text-zinc-950 leading-snug">
                        Why KV Caching Cuts Decoding Compute from O(n²) to O(n)
                      </h2>
                    </div>

                    <div className="divide-y divide-zinc-100 border-t border-zinc-100">
                      <div className="py-3 first:pt-3 last:pb-0 flex items-start gap-3">
                        <span className="font-mono tabular-nums text-[11px] text-zinc-400 pt-0.5 shrink-0">
                          01
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-zinc-900">
                            Memory bandwidth replaces FLOPs as the bottleneck
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-zinc-600">
                            Caching prior Key and Value tensors eliminates redundant attention
                            passes per generated token, making batch size bound by HBM capacity{' '}
                            <span className="font-mono text-[11px] text-zinc-500">[1][2]</span>.
                          </p>
                        </div>
                      </div>

                      <div className="py-3 first:pt-3 last:pb-0 flex items-start gap-3">
                        <span className="font-mono tabular-nums text-[11px] text-zinc-400 pt-0.5 shrink-0">
                          02
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-zinc-900">
                            Grouped-Query Attention reduces cache footprint 4–8×
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-zinc-600">
                            Sharing K/V heads across query groups cuts per-token VRAM pressure
                            with near-identical perplexity at 32k+ context{' '}
                            <span className="font-mono text-[11px] text-zinc-500">[3][4]</span>.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Audio Waveform UI Preview (Stateless) */}
                  <div className="px-5 sm:px-6 py-4 bg-zinc-50/90 border-t border-zinc-200/80 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenDemo(DEFAULT_DEMO_ID)}
                          aria-label="Open KV Cache audio demo"
                          className="w-8 h-8 rounded-full bg-zinc-900 text-white hover:bg-zinc-800 transition-colors inline-flex items-center justify-center shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-2 cursor-pointer"
                        >
                          <svg
                            className="w-3.5 h-3.5 translate-x-[1px]"
                            viewBox="0 0 16 16"
                            fill="currentColor"
                            aria-hidden="true"
                          >
                            <path d="M4.5 3.25L12.75 8L4.5 12.75V3.25Z" />
                          </svg>
                        </button>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-zinc-900 truncate">
                            Two-host deep dive · Maya &amp; Devon
                          </p>
                          <p className="text-[11px] text-zinc-500 truncate">
                            Interrupt anytime to ask follow-up questions
                          </p>
                        </div>
                      </div>

                      <span className="font-mono tabular-nums text-[11px] text-zinc-500 whitespace-nowrap shrink-0">
                        01:42 / 04:15
                      </span>
                    </div>

                    {/* Crisp Deterministic Waveform */}
                    <div
                      className="h-9 flex items-center gap-[3px] px-0.5"
                      role="img"
                      aria-label="Audio waveform preview at 1 minute 42 seconds of 4 minutes 15 seconds"
                    >
                      {WAVEFORM_BARS.map((heightPct, index) => (
                        <span
                          key={index}
                          style={{ height: `${heightPct}%` }}
                          className={`flex-1 rounded-full ${
                            index < PLAYED_BAR_COUNT ? 'bg-zinc-900' : 'bg-zinc-300'
                          }`}
                        />
                      ))}
                    </div>

                    <p className="text-xs text-zinc-600 leading-relaxed truncate">
                      <span className="font-medium text-zinc-900">Devon:</span> “Once context
                      stretches past 32k tokens, the KV cache—not the model weights—dominates VRAM.”
                    </p>
                  </div>
                </div>
              )}

              {/* Subtle 1-Click Demo Footer Bar */}
              <div className="px-4 sm:px-5 py-3 border-t border-zinc-200/80 bg-white flex items-center justify-between gap-4">
                <span className="text-xs text-zinc-500 hidden sm:inline truncate">
                  Includes full brief, citations &amp; audio sample
                </span>
                <button
                  type="button"
                  onClick={() => onOpenDemo(DEFAULT_DEMO_ID)}
                  className="text-xs font-medium text-zinc-900 hover:text-zinc-600 transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 ml-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:rounded cursor-pointer"
                >
                  <span>Open KV Cache Demo (Free, no key needed)</span>
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* "How your keys are handled" Modal */}
      {isKeyNoticeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/35 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="key-handling-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setIsKeyNoticeOpen(false);
            }
          }}
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-zinc-200 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between gap-4">
              <h2
                id="key-handling-title"
                className="text-sm font-semibold text-zinc-950 tracking-tight"
              >
                How your keys are handled
              </h2>
              <button
                type="button"
                onClick={() => setIsKeyNoticeOpen(false)}
                aria-label="Close key handling notice"
                className="p-1 rounded-md text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 cursor-pointer"
              >
                <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M4 4L12 12M12 4L4 12"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-sm leading-relaxed text-zinc-600">
              <p>
                Keys stay in browser memory for this session, travel over HTTPS, are encrypted in
                RAM-only Redis for up to 30 minutes, deleted as soon as your job finishes, and
                never saved to our database.
              </p>
              <p className="text-xs text-zinc-600 bg-zinc-50 border border-zinc-200/80 rounded-lg px-3.5 py-2.5">
                <span className="font-medium text-zinc-900">Tip:</span> use a separate key with a
                $5 monthly cap.
              </p>
            </div>

            <div className="px-5 py-3.5 border-t border-zinc-100 bg-zinc-50/70 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setIsKeyNoticeOpen(false);
                  onStartWithKey();
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Enter keys
              </button>
              <button
                type="button"
                onClick={() => setIsKeyNoticeOpen(false)}
                className="px-3.5 py-1.5 rounded-lg bg-zinc-900 text-white text-xs font-medium hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-2 cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LandingPage;
