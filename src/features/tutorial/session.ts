import { useAppStore } from "../../app/appStore";
import { commands } from "../../shared/api/commands";
import type { Sandbox } from "../../shared/bindings/Sandbox";
import type { SandboxStage } from "../../shared/bindings/SandboxStage";
import { i18n } from "../../shared/i18n";
import { useDeckStore } from "../decks/deckStore";

export const session: { showcase: string | null } = { showcase: null };

/** Opens the practice profile, prepared as far as the chapter needs, and shows it. */
export async function prepare(stage: SandboxStage): Promise<Sandbox> {
  const sandbox = await commands.tutorialSandbox(stage, {
    profile: i18n.t("tutorial.sandbox.profile"),
    deck: i18n.t("tutorial.sandbox.deck"),
    draftProfile: i18n.t("tutorial.sandbox.draftProfile"),
    draftDeck: i18n.t("tutorial.sandbox.draftDeck"),
  });
  session.showcase = sandbox.showcase;
  await useAppStore.getState().refresh();
  await useDeckStore.getState().load();
  return sandbox;
}
