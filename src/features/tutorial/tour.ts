import { useSyncExternalStore } from "react";
import { type StartOptions, type StepAction, Tour, tauriStorage } from "tauri-plugin-tutorial";
import { type Route, useAppStore } from "../../app/appStore";
import { commands } from "../../shared/api/commands";
import { i18n } from "../../shared/i18n";
import { useDeckStore } from "../decks/deckStore";
import { useSearchStore } from "../search/searchStore";
import { CHAPTERS } from "./chapterIds";
import { session } from "./session";

let returnTo: Route = "cards";
let failed = false;

export const tour = new Tour({
  storage: tauriStorage,
  onEnd: async ({ tracked }) => {
    if (!tracked) return;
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
 * the program, later whether to finish the tutorial accepted then and left halfway. Declining is
 * remembered; the tutorial stays available in Settings.
 */
export async function offerTutorial(): Promise<void> {
  const { offer, position } = await tour.load();
  if (tour.running) return;
  if (offer === "pending") {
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
  if (offer !== "accepted" || !position) return;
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
