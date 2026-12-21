import React, { useEffect, useRef, useState } from "react";
import { Room, RoomEvent, Track, RemoteTrack, ConnectionState } from "livekit-client";

interface Segment {
  segment_id: string;
  speaker_id: string;
  article_section_id: string;
  dialogue_text: string;
  segment_summary: string;
  audio_url: string;
}

interface Manifest {
  episode_id: string;
  title: string;
  tts_provider: string;
  segments: Segment[];
}

interface Cursor {
  segment_idx: number;
  segment_id: string;
  speaker_id: string;
  offset_ms: number;
  segment_summary: string;
  paused_at_ms: number;
}

type PlayerMode = "IDLE" | "PLAYING" | "PAUSED" | "CONNECTING_QA" | "LIVE_QA";

const IDLE_DISCONNECT_MS = 2 * 60 * 1000; // 2 minutes

interface PodcastPlayerProps {
  episodeId: string;
  provider?: "cartesia" | "elevenlabs";
  allowLiveQA?: boolean;
}

export const PodcastPlayer: React.FC<PodcastPlayerProps> = ({
  episodeId,
  provider = "cartesia",
  allowLiveQA = true,
}) => {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [mode, setMode] = useState<PlayerMode>("IDLE");
  const [currentIdx, setCurrentIdx] = useState(0);
  const [offsetMs, setOffsetMs] = useState(0);
  const [roomWarm, setRoomWarm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notGenerated, setNotGenerated] = useState(false);
  const [generating, setGenerating] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const preloaderRef = useRef<HTMLAudioElement | null>(null);
  const greetingRef = useRef<HTMLAudioElement | null>(null);
  const liveAudioContainerRef = useRef<HTMLDivElement | null>(null);
  const roomRef = useRef<Room | null>(null);
  const savedCursorRef = useRef<Cursor | null>(null);
  const idleTimerRef = useRef<number | null>(null);

  const clearIdleTimer = () => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  };

  const disconnectRoom = async () => {
    clearIdleTimer();
    const room = roomRef.current;
    roomRef.current = null;
    setRoomWarm(false);
    if (liveAudioContainerRef.current) {
      liveAudioContainerRef.current.innerHTML = "";
    }
    if (room) {
      try {
        await room.disconnect();
      } catch (e: any) {
        setError(`Cleanup error: ${e?.message || e}`);
      }
    }
  };

  // 1. Load episode manifest + preload jump_in.mp3
  useEffect(() => {
    let cancelled = false;
    setError(null);
    setManifest(null);
    setNotGenerated(false);
    setGenerating(false);

    if (greetingRef.current) {
      greetingRef.current.src = "/api/podcast/assets/jump_in.mp3";
      greetingRef.current.load();
    }

    fetch(`/api/podcast/episodes/${episodeId}/manifest?provider=${provider}`)
      .then((r) => {
        if (r.status === 404) {
          if (!cancelled) setNotGenerated(true);
          return null;
        }
        if (!r.ok) throw new Error(`Failed to load manifest (${r.status})`);
        return r.json() as Promise<Manifest>;
      })
      .then((data) => {
        if (cancelled || !data) return;
        setManifest(data);
        if (data.segments.length > 0 && preloaderRef.current) {
          preloaderRef.current.src = data.segments[0].audio_url;
          preloaderRef.current.load();
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });

    return () => {
      cancelled = true;
      audioRef.current?.pause();
      greetingRef.current?.pause();
      void disconnectRoom();
    };
  }, [episodeId, provider]);

  const handleGeneratePodcast = async () => {
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/podcast/episodes/${encodeURIComponent(episodeId)}/generate?provider=${encodeURIComponent(provider)}`,
        { method: "POST" }
      );
      if (!res.ok) throw new Error(`Generation failed (${res.status})`);
      const data: Manifest = await res.json();
      setManifest(data);
      setNotGenerated(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setGenerating(false);
    }
  };

  // 2. Passive playback helpers
  const preloadNext = (idx: number, segs: Segment[]) => {
    if (idx + 1 < segs.length && preloaderRef.current) {
      preloaderRef.current.src = segs[idx + 1].audio_url;
      preloaderRef.current.load();
    }
  };

  const playSegment = (idx: number, startSec = 0) => {
    if (!manifest || !audioRef.current) return;
    if (idx >= manifest.segments.length) {
      // Reset cleanly to the first segment after the final segment finishes
      setCurrentIdx(0);
      setOffsetMs(0);
      savedCursorRef.current = null;
      setMode("IDLE");
      return;
    }
    const seg = manifest.segments[idx];
    setCurrentIdx(idx);
    audioRef.current.src = seg.audio_url;
    audioRef.current.currentTime = Math.max(0, startSec);
    audioRef.current.play().catch((e) => setError(`Playback error: ${e.message}`));
    preloadNext(idx, manifest.segments);
    setMode("PLAYING");
  };

  const handlePlay = () => {
    if (!manifest) return;
    if (mode === "PAUSED" && savedCursorRef.current) {
      playSegment(savedCursorRef.current.segment_idx, savedCursorRef.current.offset_ms / 1000);
    } else {
      playSegment(currentIdx, offsetMs / 1000);
    }
  };

  const handlePauseOnly = () => {
    if (!audioRef.current || !manifest) return;
    audioRef.current.pause();
    const seg = manifest.segments[currentIdx];
    savedCursorRef.current = {
      segment_idx: currentIdx,
      segment_id: seg.segment_id,
      speaker_id: seg.speaker_id,
      offset_ms: Math.round(audioRef.current.currentTime * 1000),
      segment_summary: seg.segment_summary,
      paused_at_ms: Date.now(),
    };
    setMode("PAUSED");
  };

  // 3. Pause & Ask Live (0ms local greeting on first connect; 0ms unmute on repeat asks)
  const handlePauseAndAsk = async () => {
    if (!manifest || !audioRef.current) return;
    setError(null);
    clearIdleTimer();

    // Pause passive audio locally in <20ms and save exact cursor
    audioRef.current.pause();
    const seg = manifest.segments[currentIdx];
    const currentOffsetMs = Math.round(audioRef.current.currentTime * 1000);
    savedCursorRef.current = {
      segment_idx: currentIdx,
      segment_id: seg.segment_id,
      speaker_id: seg.speaker_id,
      offset_ms: currentOffsetMs,
      segment_summary: seg.segment_summary,
      paused_at_ms: Date.now(),
    };

    // FAST PATH: Reuse already-connected LiveKit room (0ms reconnect + continuous memory!)
    if (roomRef.current && roomRef.current.state === ConnectionState.Connected) {
      try {
        const recentDialogue = manifest.segments
          .slice(Math.max(0, currentIdx - 1), currentIdx + 1)
          .map((recentSegment) => `${recentSegment.speaker_id}: ${recentSegment.dialogue_text}`)
          .join("\n");
        const cursorBytes = new TextEncoder().encode(
          JSON.stringify({
            type: "cursor_update",
            segment_id: seg.segment_id,
            segment_summary: seg.segment_summary,
            offset_ms: currentOffsetMs,
            recent_dialogue: recentDialogue,
          })
        );
        await roomRef.current.localParticipant.publishData(cursorBytes, { reliable: true });
        liveAudioContainerRef.current
          ?.querySelectorAll("audio")
          .forEach((el) => (el.muted = false));
        await roomRef.current.localParticipant.setMicrophoneEnabled(true);
        setMode("LIVE_QA");
        return;
      } catch {
        // Fall through to fresh connect if reused room dropped
        await disconnectRoom();
      }
    }

    // FIRST CONNECT: Play pre-generated jump_in.mp3 immediately at 0ms while LiveKit connects
    setMode("CONNECTING_QA");
    if (greetingRef.current) {
      greetingRef.current.currentTime = 0;
      greetingRef.current.play().catch(() => {});
    }

    const room = new Room();
    roomRef.current = room;

    try {
      const res = await fetch(`/api/podcast/episodes/${episodeId}/livekit-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          segment_id: seg.segment_id,
          segment_summary: seg.segment_summary,
          offset_ms: currentOffsetMs,
        }),
      });
      if (!res.ok) throw new Error(`Token request failed (${res.status})`);
      const { url, token } = await res.json();

      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        if (track.kind === Track.Kind.Audio && liveAudioContainerRef.current) {
          const el = track.attach();
          el.muted = false;
          liveAudioContainerRef.current.innerHTML = "";
          liveAudioContainerRef.current.appendChild(el);
        }
      });

      room.on(RoomEvent.Disconnected, () => {
        setRoomWarm(false);
        if (liveAudioContainerRef.current) {
          liveAudioContainerRef.current.innerHTML = "";
        }
      });

      await room.connect(url, token);
      liveAudioContainerRef.current
        ?.querySelectorAll("audio")
        .forEach((el) => (el.muted = false));
      // preConnectBuffer belongs in LiveKit's 3rd arg (publish options)
      await room.localParticipant.setMicrophoneEnabled(
        true,
        undefined,
        { preConnectBuffer: true } as any
      );

      setRoomWarm(true);
      setMode("LIVE_QA");
    } catch (e: any) {
      setError(`Live Q&A error: ${e?.message || e}`);
      await disconnectRoom();
      setMode("PAUSED");
    }
  };

  // 4. Mute mic on Resume + start 2-minute idle auto-disconnect
  const handleResumePodcast = async () => {
    liveAudioContainerRef.current
      ?.querySelectorAll("audio")
      .forEach((el) => (el.muted = true));

    const room = roomRef.current;
    if (room && room.state === ConnectionState.Connected) {
      try {
        const stopBytes = new TextEncoder().encode(JSON.stringify({ type: "stop_speaking" }));
        await room.localParticipant.publishData(stopBytes, { reliable: true });
      } catch (e: unknown) {
        setError(`Host stop error: ${e instanceof Error ? e.message : String(e)}`);
      }

      try {
        await room.localParticipant.setMicrophoneEnabled(false);
      } catch (e: any) {
        setError(`Mic mute error: ${e?.message || e}`);
      }
      clearIdleTimer();
      idleTimerRef.current = window.setTimeout(() => {
        void disconnectRoom();
      }, IDLE_DISCONNECT_MS);
    }

    const cursor = savedCursorRef.current;
    if (!cursor) {
      playSegment(currentIdx, 0);
      return;
    }
    const qaDurationMs = Date.now() - cursor.paused_at_ms;
    const resumeSec =
      qaDurationMs > 10_000
        ? Math.max(0, (cursor.offset_ms - 1500) / 1000)
        : cursor.offset_ms / 1000;

    playSegment(cursor.segment_idx, resumeSec);
  };

  if (notGenerated && !manifest) {
    return (
      <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-gray-50 p-4">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Interactive Audio Discussion</h3>
          <p className="text-xs text-gray-500">
            Turn this article into a two-host podcast you can pause and question live.
          </p>
          {error && <p className="mt-2 text-xs text-red-600" role="alert">{error}</p>}
        </div>
        <button
          onClick={handleGeneratePodcast}
          disabled={generating}
          className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:bg-gray-400"
        >
          {generating ? "Generating (~12s)..." : "Create Podcast"}
        </button>
      </div>
    );
  }

  if (!manifest) {
    return (
      <div className="rounded-xl border border-gray-200 p-4 text-sm text-gray-500">
        {error ? `Error: ${error}` : "Loading podcast episode..."}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-gray-900">{manifest.title}</h3>
          <p className="text-xs text-gray-500">
            Status: <span className="font-mono font-medium">{mode}</span> · Segment{" "}
            {manifest.segments[currentIdx]?.segment_id} ({Math.round(offsetMs / 1000)}s)
            {roomWarm && mode !== "LIVE_QA" ? " · Host warm (instant Q&A)" : ""}
          </p>
        </div>

        <div className="flex gap-2">
          {(mode === "IDLE" || mode === "PAUSED") && (
            <button
              onClick={handlePlay}
              className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
            >
              {mode === "PAUSED" ? "Resume" : "Play Podcast"}
            </button>
          )}

          {mode === "PLAYING" && (
            <>
              <button
                onClick={handlePauseOnly}
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Pause
              </button>
              {allowLiveQA && (
                <button
                  onClick={handlePauseAndAsk}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                >
                  Pause &amp; Ask Live
                </button>
              )}
            </>
          )}

          {mode === "CONNECTING_QA" && (
            <button
              disabled
              className="rounded-lg bg-blue-400 px-4 py-2 text-sm font-medium text-white"
            >
              Connecting mic...
            </button>
          )}

          {mode === "LIVE_QA" && (
            <button
              onClick={handleResumePodcast}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
            >
              Done Asking — Resume Podcast
            </button>
          )}
        </div>
      </div>

      {mode === "LIVE_QA" && (
        <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
          Mic is live — ask Host A anything about the article, or interrupt mid-sentence.
        </div>
      )}

      {error && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Hidden audio elements */}
      <audio
        ref={audioRef}
        onTimeUpdate={() => setOffsetMs(Math.round((audioRef.current?.currentTime || 0) * 1000))}
        onEnded={() => playSegment(currentIdx + 1, 0)}
      />
      <audio ref={preloaderRef} preload="auto" />
      <audio ref={greetingRef} preload="auto" />
      <div ref={liveAudioContainerRef} />

      {/* Interactive Transcript */}
      <div className="mt-4 max-h-72 space-y-2 overflow-y-auto pr-1">
        {manifest.segments.map((seg, idx) => (
          <div
            key={seg.segment_id}
            onClick={() => mode !== "LIVE_QA" && playSegment(idx, 0)}
            className={`cursor-pointer rounded-lg border p-3 text-sm transition ${
              idx === currentIdx
                ? "border-blue-400 bg-blue-50"
                : "border-gray-100 bg-gray-50 hover:border-gray-300"
            }`}
          >
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              {seg.speaker_id === "host_a" ? "Host A" : "Host B"} · {seg.segment_id}
            </div>
            <p className="text-gray-800">{seg.dialogue_text}</p>
          </div>
        ))}
      </div>
    </div>
  );
};