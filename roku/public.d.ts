export * from "../lib/index";
import type { ReactVideoProps, VideoRef } from "../lib/index";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import type { loadEvent, progressEvent } from "./events";
import type { NativeErrorDetails } from "./events";
export interface VideoObservation {
  readonly kind: "state" | "progress" | "duration" | "frame" | "seek" | "error" | "error-details";
  readonly snapshot: {
    readonly state: string;
    readonly position?: number;
    readonly duration?: number;
    readonly renderedPosition?: number;
    readonly error?: NativeErrorDetails;
  };
  readonly seekTime?: number;
}

export type DownloadedRanges = ReadonlyArray<readonly [number, number]>;

export type RokuFormat = "hls" | "dash" | "mp4" | "mkv" | "ism";

export function resolveRokuVideoFormat(
  uri: string,
  type?: string,
  fallback?: RokuFormat,
): RokuFormat | undefined;
export interface RokuVideoHandle {
  hasActiveSource(): boolean;
  getDownloadedTimeRanges(): DownloadedRanges | undefined;
}
export type RokuVideoRef = VideoRef & RokuVideoHandle;
export interface RokuVideoEvents {
  onRokuVideoObservation?: (event: VideoObservation) => void;
  onRokuLoad?: (event: ReturnType<typeof loadEvent> & { startPositionSeconds?: number }) => void;
  onRokuProgress?: (
    event: ReturnType<typeof progressEvent> & { loadedTimeRanges?: DownloadedRanges },
  ) => void;
  onRokuBufferingProgress?: (percent: number) => void;
}
export const Video: ForwardRefExoticComponent<
  ReactVideoProps & RokuVideoEvents & RefAttributes<RokuVideoRef>
>;
export default Video;
