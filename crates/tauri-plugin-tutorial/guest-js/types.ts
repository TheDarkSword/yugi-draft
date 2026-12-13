export type Offer = "pending" | "accepted" | "declined";

export interface Position {
  chapter: string;
  step: number;
}

export interface TutorialState {
  offer: Offer;
  completed: string[];
  position: Position | null;
  /** The app version whose new steps were last offered; null until the first answer. */
  seen: string | null;
}

export interface TutorialStorage {
  load(): Promise<TutorialState>;
  save(state: TutorialState): Promise<void>;
  reset(): Promise<TutorialState>;
}

export type Target = string | (() => Element | null);

export type Side = "start" | "end";

export type Edge = "top" | "bottom";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}
