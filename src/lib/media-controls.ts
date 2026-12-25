import { Capacitor } from "@capacitor/core";
import type { MediaSessionPlugin } from "@capgo/capacitor-media-session";

/**
 * The system media controls: lock screen, notification and headset buttons.
 *
 * Browsers and the iPhone app have the Media Session API. Android's WebView
 * does not, so there a plugin shows the controls. The plugin also runs the
 * foreground service that keeps Android from stopping the audio while the
 * screen is locked, which makes these controls part of playback on Android.
 *
 * Every call is best effort: audio plays on when the controls fail.
 */
export interface MediaControlsInfo {
  title: string;
  artist: string;
  play: () => void;
  pause: () => void;
  /** Back 10 seconds. Not offered on Android, whose button shows "30". */
  skipBack?: () => void;
}

export interface MediaControls {
  show: (info: MediaControlsInfo) => void;
  setPlaying: (playing: boolean) => void;
  clear: () => void;
}

const ALBUM = "Cadencia";

const browserControls: MediaControls = {
  show: ({ title, artist, play, pause, skipBack }) => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title,
      artist,
      album: ALBUM,
      artwork: [
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
    });
    setBrowserHandler("play", play);
    setBrowserHandler("pause", pause);
    setBrowserHandler("seekbackward", skipBack ?? null);
  },
  setPlaying: (playing) => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.playbackState = playing ? "playing" : "paused";
  },
  clear: () => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.playbackState = "none";
    setBrowserHandler("play", null);
    setBrowserHandler("pause", null);
    setBrowserHandler("seekbackward", null);
  },
};

function setBrowserHandler(
  action: MediaSessionAction,
  handler: (() => void) | null,
): void {
  try {
    navigator.mediaSession.setActionHandler(action, handler);
  } catch {
    // This browser does not know the action; the other buttons still work.
  }
}

/** Calls run in order, because the plugin loads on first use. */
let androidQueue: Promise<void> = Promise.resolve();

function onAndroid(call: (plugin: MediaSessionPlugin) => Promise<unknown>): void {
  androidQueue = androidQueue
    .then(async () => {
      const { MediaSession } = await import("@capgo/capacitor-media-session");
      await call(MediaSession);
    })
    .catch((error: unknown) => {
      console.warn("Cadencia: media controls unavailable", error);
    });
}

const androidControls: MediaControls = {
  show: ({ title, artist, play, pause }) => {
    onAndroid((plugin) => plugin.setMetadata({ title, artist, album: ALBUM }));
    onAndroid((plugin) => plugin.setActionHandler({ action: "play" }, play));
    onAndroid((plugin) => plugin.setActionHandler({ action: "pause" }, pause));
  },
  setPlaying: (playing) =>
    onAndroid((plugin) =>
      plugin.setPlaybackState({ playbackState: playing ? "playing" : "paused" }),
    ),
  clear: () => {
    onAndroid((plugin) => plugin.setPlaybackState({ playbackState: "none" }));
    onAndroid((plugin) => plugin.setActionHandler({ action: "play" }, null));
    onAndroid((plugin) => plugin.setActionHandler({ action: "pause" }, null));
  },
};

export function mediaControls(): MediaControls {
  return Capacitor.getPlatform() === "android"
    ? androidControls
    : browserControls;
}
