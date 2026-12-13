import { getVersion } from "@tauri-apps/api/app";
import { useSyncExternalStore } from "react";
import {
  type Chapter,
  newsSince,
  type StartOptions,
  type StepAction,
  Tour,
  tauriStorage,
} from "tauri-plugin-tutorial";
import { type Route, useAppStore } from "../../app/appStore";
import { commands } from "../../shared/api/commands";
import { i18n } from "../../shared/i18n";
import { useDeckStore } from "../decks/deckStore";
import { useSearchStore } from "../search/searchStore";
import { CHAPTERS } from "./chapterIds";
import { session } from "./session";

/** Users of the versions that came before the news existed have seen those of the first one. */
const FIRST_RELEASE = "1.0.0";

let returnTo: Route = "cards";
let failed = false;

export const tour = new Tour({
  storage: tauriStorage,
  onEnd: async () => {
    if (session.showcase === null) return;
    await useDeckStore.getState().flush();
    await commands.tutorialSandboxClose();
    session.showcase = null;
    useSearchStore.getState().update({ text: "" });
    const app = useAppStore.getState();
    await app.refresh();
    if (useAppStore.getState().hasProfile) await useDeckStore.getState().load();
    if (useAppStore.getState().hasProfile) app.navigate(returnTo);
    if (failed) app.showNotice(i18n.t("tutorial.failed"));
    failed = false;
  },
  onError: () => {
    failed = true;
    useAppStore.getState().showNotice(i18n.t("tutorial.failed"));
  },
});

export const useTourView = () => useSyncExternalStore(tour.subscribe, tour.getView, tour.getView);

export async function startTutorial({
  greeted = false,
  ...options
}: Pick<StartOptions, "from" | "only"> & { greeted?: boolean } = {}): Promise<void> {
  if (tour.running) return;
  returnTo = useAppStore.getState().route;
  const { buildChapters } = await import("./chapters");
  if (!tour.running) tour.start(buildChapters({ greeted }), options);
}

function showNews(chapters: Chapter[]): void {
  returnTo = useAppStore.getState().route;
  tour.start(chapters, { track: false });
}

const ask = (id: string, text: string, actions: readonly StepAction[]) =>
  tour.start([{ id, title: "", steps: [{ id, text, closable: false, actions }] }], {
    track: false,
  });

const action = (label: string, run: StepAction["run"], primary = false): StepAction => ({
  label: i18n.t(label),
  run,
  primary,
});

const decline = (label: string) =>
  action(label, async () => {
    await tour.setOffer("declined");
    ask("declined", i18n.t("tutorial.declined.text"), [
      action("tutorial.declined.ok", () => tour.exit(), true),
    ]);
  });

const begin = (options: Parameters<typeof startTutorial>[0]) => async () => {
  tour.exit();
  await startTutorial(options);
};

/**
 * At startup the guide speaks only if he has something to ask: on the first launch whether to show
 * the program; after an update that brought new steps, whether to show them; otherwise whether to
 * finish the tutorial accepted on the first launch and left halfway. Every answer is remembered;
 * the whole tutorial, news included, stays available in Settings.
 */
export async function offerTutorial(): Promise<void> {
  const [{ offer, position, seen }, current] = await Promise.all([tour.load(), getVersion()]);
  if (tour.running) return;
  if (offer === "pending") {
    if (seen === null) await tour.setSeen(current);
    const accept = async () => {
      await tour.setOffer("accepted");
      await begin({ greeted: true })();
    };
    ask("offer", i18n.t("tutorial.offer.text"), [
      action("tutorial.offer.yes", accept, true),
      decline("tutorial.offer.no"),
    ]);
    return;
  }
  const { buildChapters } = await import("./chapters");
  const news = newsSince(buildChapters(), seen ?? FIRST_RELEASE, current);
  if (news.length > 0 && !tour.running) {
    const answer = (then: () => void) => async () => {
      await tour.setSeen(current);
      then();
    };
    ask("news", i18n.t("tutorial.news.text", { version: current }), [
      action(
        "tutorial.news.yes",
        answer(() => showNews(news)),
        true,
      ),
      action(
        "tutorial.news.no",
        answer(() =>
          ask("declined", i18n.t("tutorial.declined.text"), [
            action("tutorial.declined.ok", () => tour.exit(), true),
          ]),
        ),
      ),
    ]);
    return;
  }
  if (offer !== "accepted" || !position || tour.running) return;
  const skip = decline("tutorial.unfinished.skip");
  if (position.chapter === CHAPTERS[0]) {
    ask("unfinished", i18n.t("tutorial.unfinished.again"), [
      action("tutorial.unfinished.restart", begin({ greeted: true }), true),
      skip,
    ]);
    return;
  }
  const chapter = i18n.t(`tutorial.chapters.${position.chapter}`);
  ask("unfinished", i18n.t("tutorial.unfinished.text", { chapter }), [
    action("tutorial.unfinished.resume", begin({ from: position.chapter }), true),
    action("tutorial.unfinished.restart", begin({ greeted: true })),
    skip,
  ]);
}
