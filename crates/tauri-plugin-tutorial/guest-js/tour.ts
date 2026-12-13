import { emptyState } from "./storage";
import type { Edge, Offer, Side, Target, TutorialState, TutorialStorage } from "./types";

export interface StepContext {
  readonly signal: AbortSignal;
  readonly tour: Tour;
}

export interface StepAction {
  label: string;
  primary?: boolean;
  run: (context: StepContext) => void | Promise<void>;
}

export interface Step {
  id: string;
  text: string;
  target?: Target;
  /** Lets clicks reach the highlighted element; on by default when the step waits for an action. */
  interactive?: boolean;
  enter?: (context: StepContext) => void | Promise<void>;
  /** A practical step: call `done` once the user did what was asked. May return a cleanup. */
  wait?: (done: () => void, context: StepContext) => undefined | (() => void);
  /** When a practical step is skipped, does for the user what the next steps rely on. */
  skip?: (context: StepContext) => void | Promise<void>;
  /** Replaces the forward button, for questions and for steps the guide carries out itself. */
  actions?: readonly StepAction[];
  /** Off for questions whose answers already include leaving. */
  closable?: boolean;
  side?: Side;
  /** Puts the guide in a top corner, for steps whose action happens at the bottom. */
  edge?: Edge;
  /**
   * The app version that brought this step, to show it among that version's news. It must stand
   * on its own then: its chapter's and its own `enter` prepare whatever it needs.
   */
  since?: string;
}

export interface Chapter {
  id: string;
  title: string;
  steps: readonly Step[];
  enter?: (context: StepContext) => void | Promise<void>;
  /** The app version that brought the whole chapter. */
  since?: string;
}

export interface StartOptions {
  from?: string;
  /** Ends after the first chapter instead of going on with the next ones. */
  only?: boolean;
  /** Off for one-off dialogues that must not count as progress. */
  track?: boolean;
}

export interface EndResult {
  finished: boolean;
  tracked: boolean;
}

export interface TourOptions {
  storage: TutorialStorage;
  onEnd?: (result: EndResult) => void | Promise<void>;
  onError?: (error: unknown) => void;
  /** Time to let the user see the result of a practical step before moving on. */
  advanceDelay?: number;
}

export type TourView =
  | { status: "idle" }
  | {
      status: "running";
      chapter: Chapter;
      chapterIndex: number;
      chapterCount: number;
      step: Step;
      stepIndex: number;
      ready: boolean;
      waiting: boolean;
      last: boolean;
    };

type Run = { chapters: readonly Chapter[]; only: boolean; track: boolean };

const IDLE: TourView = { status: "idle" };

export class Tour {
  readonly #options: TourOptions;
  readonly #listeners = new Set<() => void>();
  #view: TourView = IDLE;
  #state: TutorialState = emptyState();
  #loading: Promise<TutorialState> | null = null;
  #run: Run | null = null;
  #controller: AbortController | null = null;
  #dispose: (() => void) | undefined;
  #token = 0;
  #saving: Promise<void> = Promise.resolve();

  constructor(options: TourOptions) {
    this.#options = options;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getView = (): TourView => this.#view;

  get state(): TutorialState {
    return this.#state;
  }

  get running(): boolean {
    return this.#run !== null;
  }

  load(): Promise<TutorialState> {
    this.#loading ??= this.#options.storage.load().then(
      (state) => {
        this.#state = { ...emptyState(), ...state };
        return this.#state;
      },
      (error: unknown) => {
        this.#options.onError?.(error);
        return this.#state;
      },
    );
    return this.#loading;
  }

  setOffer(offer: Offer): Promise<void> {
    return this.#save({ ...this.#state, offer });
  }

  /** Remembers that the news up to this app version were offered, whatever the answer. */
  setSeen(version: string): Promise<void> {
    return this.#save({ ...this.#state, seen: version });
  }

  async reset(): Promise<TutorialState> {
    this.#state = await this.#options.storage.reset();
    return this.#state;
  }

  start(chapters: readonly Chapter[], options: StartOptions = {}): void {
    if (chapters.length === 0) return;
    const from = options.from ? chapters.findIndex((c) => c.id === options.from) : 0;
    this.#run = { chapters, only: options.only ?? false, track: options.track ?? true };
    void this.#go(Math.max(from, 0), 0);
  }

  next(): void {
    if (this.#view.status === "running" && this.#view.ready) this.#advance();
  }

  exit(): void {
    this.#end(false);
  }

  /** Leaves a practical step without doing it: its `skip` runs first, then the tour moves on. */
  async skip(): Promise<void> {
    const view = this.#view;
    const controller = this.#controller;
    if (view.status !== "running" || !view.ready || !controller) return;
    const token = ++this.#token;
    this.#dispose?.();
    this.#dispose = undefined;
    try {
      await view.step.skip?.({ signal: controller.signal, tour: this });
    } catch (error) {
      this.#options.onError?.(error);
    }
    if (token === this.#token) this.#advance();
  }

  async act(action: StepAction): Promise<void> {
    const controller = this.#controller;
    if (!controller) return;
    try {
      await action.run({ signal: controller.signal, tour: this });
    } catch (error) {
      this.#options.onError?.(error);
    }
  }

  async #go(chapterIndex: number, stepIndex: number): Promise<void> {
    const run = this.#run;
    const chapter = run?.chapters[chapterIndex];
    const step = chapter?.steps[stepIndex];
    if (!run || !chapter || !step) return this.#end(true);
    const token = ++this.#token;
    this.#cleanup();
    const controller = new AbortController();
    this.#controller = controller;
    const context: StepContext = { signal: controller.signal, tour: this };
    const view = {
      status: "running" as const,
      chapter,
      chapterIndex,
      chapterCount: run.only ? 1 : run.chapters.length,
      step,
      stepIndex,
      waiting: step.wait !== undefined,
      last:
        stepIndex === chapter.steps.length - 1 &&
        (run.only || chapterIndex === run.chapters.length - 1),
    };
    this.#set({ ...view, ready: false });
    try {
      if (stepIndex === 0) await chapter.enter?.(context);
      await step.enter?.(context);
    } catch (error) {
      if (token !== this.#token) return;
      this.#options.onError?.(error);
      return this.#end(false);
    }
    if (token !== this.#token) return;
    this.#set({ ...view, ready: true });
    if (run.track)
      void this.#save({ ...this.#state, position: { chapter: chapter.id, step: stepIndex } });
    if (step.wait) this.#dispose = step.wait(() => this.#finished(token), context) ?? undefined;
  }

  #finished(token: number): void {
    if (token !== this.#token) return;
    const advance = ++this.#token;
    setTimeout(() => {
      if (advance === this.#token) this.#advance();
    }, this.#options.advanceDelay ?? 450);
  }

  #advance(): void {
    const view = this.#view;
    const run = this.#run;
    if (view.status !== "running" || !run) return;
    const { chapter, chapterIndex, stepIndex } = view;
    if (stepIndex + 1 < chapter.steps.length) {
      void this.#go(chapterIndex, stepIndex + 1);
      return;
    }
    if (run.track && !this.#state.completed.includes(chapter.id)) {
      void this.#save({ ...this.#state, completed: [...this.#state.completed, chapter.id] });
    }
    if (!run.only && chapterIndex + 1 < run.chapters.length) void this.#go(chapterIndex + 1, 0);
    else this.#end(true);
  }

  #end(finished: boolean): void {
    const run = this.#run;
    if (!run) return;
    this.#token++;
    this.#cleanup();
    this.#run = null;
    if (finished && run.track) void this.#save({ ...this.#state, position: null });
    this.#set(IDLE);
    Promise.resolve(this.#options.onEnd?.({ finished, tracked: run.track })).catch((error) =>
      this.#options.onError?.(error),
    );
  }

  #cleanup(): void {
    this.#dispose?.();
    this.#dispose = undefined;
    this.#controller?.abort();
    this.#controller = null;
  }

  #save(state: TutorialState): Promise<void> {
    this.#state = state;
    this.#saving = this.#saving
      .then(() => this.#options.storage.save(state))
      .catch((error: unknown) => this.#options.onError?.(error));
    return this.#saving;
  }

  #set(view: TourView): void {
    this.#view = view;
    for (const listener of this.#listeners) listener();
  }
}
