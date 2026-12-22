/**
 * Turns what a Roku Video node reports into the library's native events for
 * ONE source: load start, load, progress, seek, buffer, end, error, playback
 * state, ready for display, and the track lists. Pure logic, no React; the
 * native view (RCTVideo.tsx) creates one of these per source and feeds it the
 * observations of `SceneGraphVideo`.
 *
 * Roku reports only native truth (state, position, duration, ...); nothing
 * here guesses. Events are plain callback props called with `{ nativeEvent }`,
 * the shape src/Video.tsx reads.
 */
import {
  bufferEvent,
  describeAudioTracks,
  describeTextTracks,
  endedBeforePlayingEvent,
  errorEvent,
  hostErrorEvent,
  loadEvent,
  loadStartEvent,
  playbackRateEvent,
  playbackStateEvent,
  progressEvent,
  rokuAudioTracks,
  rokuTextTracks,
  seekEvent,
  type NativeErrorDetails,
  type RokuTextTrack,
} from "./events.ts";
import type { ResolvedSource } from "./source.ts";
import { warnOnce } from "./warn.ts";

/** The event props the native view accepts, as they are named in the spec. */
export type EventName =
  | "onVideoLoadStart"
  | "onVideoLoad"
  | "onVideoProgress"
  | "onVideoSeek"
  | "onVideoEnd"
  | "onVideoBuffer"
  | "onVideoError"
  | "onVideoPlaybackStateChanged"
  | "onPlaybackRateChange"
  | "onReadyForDisplay"
  | "onAudioTracks"
  | "onTextTracks"
  | "onVolumeChange";
export type Handlers = Partial<Record<EventName, (event: { nativeEvent: unknown }) => unknown>>;

/** What `SceneGraphVideo` reports (its `onObservation`), as far as this file reads it. */
import type { DownloadedRanges, VideoObservation } from "./public";
export type { DownloadedRanges, VideoObservation } from "./public";

export interface PlaybackOptions {
  readonly resolved: ResolvedSource;
  /** The latest handlers; read on every event, so a re-render's new callbacks are used. */
  readonly handlers: () => Handlers & import("./public").RokuVideoEvents;
  readonly downloadedRanges?: () => DownloadedRanges | undefined;
  /** False when the app turned captions off, so no text track counts as selected. */
  readonly captionsOn?: () => boolean;
  /** Called when a track list or the current track changes, so the view can re-render. */
  readonly changed?: () => void;
  /** Defers the error report one turn so Roku's code and details fields arrive first. */
  readonly defer?: (run: () => void) => void;
}

export function createPlayback(options: PlaybackOptions) {
  const { resolved } = options;
  const defer = options.defer ?? ((run: () => void) => void setTimeout(run, 0));
  const state = {
    loaded: false,
    observedLoad: false,
    ended: false,
    failed: false,
    buffering: false,
    playing: false,
    durationSeen: false,
    seek: undefined as { time: number } | undefined,
    reportedSeeking: false,
    retired: false,
  };
  let audio: ReturnType<typeof rokuAudioTracks> = [];
  let currentAudio: unknown;
  let subtitles: readonly RokuTextTrack[] | undefined;
  let currentSubtitle: string | undefined;
  let lastTextTracks: string | undefined;
  let lastError: NativeErrorDetails | undefined;

  const observerFailed = () =>
    warnOnce("observer", "an event handler failed; later events are still delivered");
  /** Calls the app's handler. A handler that throws or rejects never stops later events. */
  function send(name: EventName, payload: unknown): void {
    if (state.retired) return;
    const handler = options.handlers()[name];
    if (!handler) return;
    try {
      void Promise.resolve(handler({ nativeEvent: payload })).catch(observerFailed);
    } catch {
      observerFailed();
    }
  }

  function notify<T>(handler: ((value: T) => void) | undefined, value: T) {
    if (!handler || state.retired) return;
    try {
      void Promise.resolve(handler(value)).catch(observerFailed);
    } catch {
      observerFailed();
    }
  }

  function publishPlayback(playing: boolean): void {
    const seeking = state.seek !== undefined;
    if (playing === state.playing && seeking === state.reportedSeeking) return;
    const rateChanged = playing !== state.playing;
    state.playing = playing;
    state.reportedSeeking = seeking;
    send("onVideoPlaybackStateChanged", playbackStateEvent(playing, seeking));
    if (rateChanged) send("onPlaybackRateChange", playbackRateEvent(playing));
  }

  /** The text track that shows, or none when the app turned captions off. */
  const shownSubtitle = () => ((options.captionsOn?.() ?? true) ? currentSubtitle : undefined);

  function load(event: VideoObservation): void {
    const snapshot = event.snapshot;
    const decoderReady =
      snapshot.state === "playing" || snapshot.state === "paused" || event.kind === "frame";
    if (!decoderReady || state.retired || state.loaded) return;
    const normal = state.durationSeen || event.kind === "progress" || event.kind === "frame";
    const observed = options.handlers().onRokuLoad;
    if (!normal && (state.observedLoad || !observed)) return;
    const details = loadEvent({
      currentTime: snapshot.position ?? 0,
      duration: snapshot.duration ?? 0,
      audioTracks: describeAudioTracks(audio, currentAudio),
      textTracks: describeTextTracks(subtitles ?? [], shownSubtitle()),
    });
    if (observed && !state.observedLoad) {
      state.observedLoad = true;
      const start = resolved.kind === "ready" ? resolved.source.startPosition : undefined;
      notify(observed, {
        ...details,
        ...(start === undefined ? {} : { startPositionSeconds: start }),
      });
    }
    if (normal && !state.retired) {
      state.loaded = true;
      send("onVideoLoad", details);
    }
  }

  return {
    /** Reports the start of loading, or the reason nothing can load. Call once when the source mounts. */
    start(): void {
      state.retired = false;
      if (resolved.kind === "ready")
        send("onVideoLoadStart", loadStartEvent(resolved.uri, resolved.type, resolved.isNetwork));
      else if (resolved.kind === "error") {
        warnOnce(`source:${resolved.code}`, resolved.message);
        send("onVideoError", hostErrorEvent(resolved.message, resolved.code));
      }
    },
    /** Stops all reporting for this source. */
    retire(): void {
      state.retired = true;
      state.seek = undefined;
    },
    get retired(): boolean {
      return state.retired;
    },
    get playing(): boolean {
      return state.playing;
    },

    /**
     * Records a seek request, runs `perform` (which asks the Video node), and
     * reports `isSeeking` until the node confirms the position. A failure of
     * `perform` forgets the request.
     */
    seek(time: number, perform: (time: number) => void): void {
      if (state.retired || state.failed || !Number.isFinite(time) || time < 0) return;
      const request = { time };
      const previous = state.seek;
      state.seek = request;
      try {
        perform(time);
      } catch (error) {
        if (state.seek === request) state.seek = previous;
        throw error;
      }
      publishPlayback(state.playing);
    },

    observe(event: VideoObservation): void {
      const snapshot = event.snapshot;
      const pendingSeek = state.seek;
      if (state.retired) return;
      // Firmware can send error details and a terminal finished state in either
      // order. A failed session can collect details but may never finish successfully.
      if (event.kind === "error-details" || event.kind === "error") lastError = snapshot.error ?? lastError;
      if (state.failed) return;
      notify(options.handlers().onRokuVideoObservation, event);
      if (state.retired) return;
      switch (event.kind) {
        case "state": {
          const buffering = snapshot.state === "buffering";
          if (buffering !== state.buffering) {
            state.buffering = buffering;
            send("onVideoBuffer", bufferEvent(buffering));
          }
          const playing = snapshot.state === "playing";
          if (snapshot.state === "stopped" || snapshot.state === "finished") state.seek = undefined;
          publishPlayback(playing);
          if (playing) state.ended = false;
          if (snapshot.state === "finished" && !state.ended) {
            state.ended = true;
            if (
              resolved.kind === "ready" &&
              snapshot.renderedPosition === undefined &&
              (snapshot.position ?? 0) === 0 &&
              (snapshot.duration ?? 0) > 0
            ) {
              // The stream "finished" without ever showing a frame.
              state.failed = true;
              send("onVideoError", endedBeforePlayingEvent(resolved.source.format));
            } else send("onVideoEnd", {});
          }
          load(event);
          break;
        }
        case "duration":
          state.durationSeen = true;
          load(event);
          break;
        case "progress":
          load(event);
          if (snapshot.position !== undefined && !state.retired) {
            const ranges = options.downloadedRanges?.();
            const progress = progressEvent(snapshot.position, snapshot.duration, ranges);
            notify(options.handlers().onRokuProgress, {
              ...progress,
              ...(ranges ? { loadedTimeRanges: ranges } : {}),
            });
            send("onVideoProgress", progress);
          }
          break;
        case "frame":
          load(event);
          send("onReadyForDisplay", {});
          break;
        case "seek":
          // A confirmation for a seek that has been replaced is not reported.
          if (state.seek !== pendingSeek || (pendingSeek && pendingSeek.time !== event.seekTime)) break;
          state.seek = undefined;
          send("onVideoSeek", seekEvent(snapshot.position ?? event.seekTime ?? 0, event.seekTime ?? 0));
          publishPlayback(state.playing);
          break;
        case "error":
          // Roku sets the code and the details as separate fields around the
          // state change; report once, after the fields of the same turn.
          state.failed = true;
          state.seek = undefined;
          publishPlayback(false);
          defer(() => {
            if (!state.retired) send("onVideoError", errorEvent(lastError));
          });
          break;
        case "error-details":
          break;
      }
    },

    /** A failure the Video element raised (a command it could not apply). */
    hostError(error: Error): void {
      const code = (error as { code?: unknown }).code;
      send("onVideoError", hostErrorEvent(error.message, typeof code === "string" ? code : undefined));
    },

    audioTracks(value: unknown): void {
      if (state.retired) return;
      audio = rokuAudioTracks(value);
      send("onAudioTracks", { audioTracks: describeAudioTracks(audio, currentAudio) });
      options.changed?.();
    },
    currentAudioTrack(value: unknown): void {
      if (state.retired || currentAudio === value) return;
      currentAudio = value;
      if (audio.length) send("onAudioTracks", { audioTracks: describeAudioTracks(audio, value) });
      options.changed?.();
    },
    subtitleTracks(value: unknown): void {
      if (state.retired) return;
      subtitles = rokuTextTracks(value);
      options.changed?.();
    },
    currentSubtitleTrack(value: unknown): void {
      if (state.retired) return;
      currentSubtitle = typeof value === "string" ? value : undefined;
      options.changed?.();
    },
    get audio() {
      return audio;
    },
    get subtitles(): readonly RokuTextTrack[] {
      return subtitles ?? [];
    },
    get currentSubtitle(): string | undefined {
      return currentSubtitle;
    },

    /** Reports the text tracks and which one shows, only when either changed. */
    textTracks(): void {
      if (state.retired || !subtitles) return;
      const tracks = describeTextTracks(subtitles, shownSubtitle());
      const key = JSON.stringify(tracks);
      if (key === lastTextTracks) return;
      lastTextTracks = key;
      send("onTextTracks", { textTracks: tracks });
    },
    volume(volume: number): void {
      if (!state.retired) send("onVolumeChange", { volume });
    },
  };
}

export type Playback = ReturnType<typeof createPlayback>;
