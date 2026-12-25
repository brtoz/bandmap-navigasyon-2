export interface TripNotice {
  title: string;
  text: string;
}

/** Keeps a trip going while the phone is locked or another app is open. */
export interface TripKeeper {
  /** Whether this build can do it at all. */
  readonly supported: boolean;
  /** Asks what has to be asked before a trip starts. Never fails: a refusal only hides the notification. */
  prepare(): Promise<void>;
  /** Call while the app is on screen. `onEnd` runs when the user ends the trip from outside the app. */
  start(notice: TripNotice, onEnd: () => void): void;
  update(notice: TripNotice): void;
  stop(): void;
}

/** For builds without the native module (the browser): a trip runs only while the page is open. */
export class NoTripKeeper implements TripKeeper {
  readonly supported = false;
  async prepare() {}
  start() {}
  update() {}
  stop() {}
}
