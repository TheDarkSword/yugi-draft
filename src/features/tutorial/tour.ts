import { useSyncExternalStore } from "react";
import { type Chapter, type StartOptions, Tour, tauriStorage } from "tauri-plugin-tutorial";
import { type Route, useAppStore } from "../../app/appStore";
import { commands } from "../../shared/api/commands";
import { i18n } from "../../shared/i18n";
import { useDeckStore } from "../decks/deckStore";
import { useSearchStore } from "../search/searchStore";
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

const say = (id: string, actions: NonNullable<Chapter["steps"][number]["actions"]>): Chapter => ({
  id,
  title: "",
  steps: [{ id, text: i18n.t(`tutorial.${id}.text`), closable: false, actions }],
});

/** On the first launch the guide introduces itself and asks; the answer is remembered. */
export async function offerTutorial(): Promise<void> {
  const state = await tour.load();
  if (state.offer !== "pending" || tour.running) return;
  tour.start(
    [
      say("offer", [
        {
          label: i18n.t("tutorial.offer.yes"),
          primary: true,
          run: async () => {
            await tour.setOffer("accepted");
            tour.exit();
            await startTutorial({ greeted: true });
          },
        },
        {
          label: i18n.t("tutorial.offer.no"),
          run: async () => {
            await tour.setOffer("declined");
            tour.start(
              [
                say("declined", [
                  { label: i18n.t("tutorial.declined.ok"), primary: true, run: () => tour.exit() },
                ]),
              ],
              {
                track: false,
              },
            );
          },
        },
      ]),
    ],
    { track: false },
  );
}
