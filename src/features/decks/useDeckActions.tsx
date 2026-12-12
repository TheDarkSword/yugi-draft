import { open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { errorPayload } from "../../shared/api/commands";
import type { DeckListItem } from "../../shared/bindings/DeckListItem";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { PromptDialog } from "../../shared/ui/PromptDialog";
import { useDeckStore } from "./deckStore";

const MAX_NAME = 60;

type Dialog =
  | { kind: "new" }
  | { kind: "rename"; deck: DeckListItem }
  | { kind: "duplicate"; deck: DeckListItem }
  | { kind: "delete"; deck: DeckListItem };

/** Creating, loading, renaming, duplicating and deleting decks, with their dialogs. */
export function useDeckActions() {
  const { t } = useTranslation();
  const showNotice = useAppStore((state) => state.showNotice);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const fail = (error: unknown) => {
    const { kind, message } = errorPayload(error);
    showNotice(t(`errors.${kind}`, { message }));
  };
  const run = (task: () => Promise<unknown>) => {
    setDialog(null);
    task().catch(fail);
  };

  const loadYdk = async () => {
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "YDK", extensions: ["ydk"] }],
    });
    if (typeof path !== "string") return;
    try {
      const imported = await useDeckStore.getState().importYdk(path);
      const { check, name } = useDeckStore.getState();
      const missing =
        check?.issues.reduce(
          (sum, issue) => (issue.kind === "notOwned" ? sum + issue.used - issue.owned : sum),
          0,
        ) ?? 0;
      const parts = [t("deck.loaded", { name })];
      if (missing > 0) parts.push(t("deck.loadedMissing", { count: missing }));
      if (imported.unknown > 0) parts.push(t("deck.loadedUnknown", { count: imported.unknown }));
      showNotice(parts.join(" "));
    } catch (error) {
      fail(error);
    }
  };

  const confirmName = (name: string) => {
    if (!dialog) return;
    const store = useDeckStore.getState();
    if (dialog.kind === "new") run(() => store.create(name));
    else if (dialog.kind === "rename") run(() => store.rename(dialog.deck.id, name));
    else if (dialog.kind === "duplicate") run(() => store.duplicate(dialog.deck.id, name));
  };

  const naming = dialog && dialog.kind !== "delete" ? dialog : null;
  const initial =
    naming?.kind === "rename"
      ? naming.deck.name
      : naming?.kind === "duplicate"
        ? t("deck.copyName", { name: naming.deck.name }).slice(0, MAX_NAME)
        : t("deck.defaultName");

  const dialogs = (
    <>
      <PromptDialog
        open={naming !== null}
        title={naming ? t(`deck.${naming.kind}`) : ""}
        label={t("deck.nameLabel")}
        initial={initial}
        maxLength={MAX_NAME}
        confirmLabel={
          naming?.kind === "rename"
            ? t("common.save")
            : naming?.kind === "duplicate"
              ? t("deck.duplicate")
              : t("deck.create")
        }
        cancelLabel={t("common.cancel")}
        onConfirm={confirmName}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog?.kind === "delete"}
        title={t("deck.deleteTitle")}
        confirmLabel={t("deck.deleteConfirm")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={() => {
          if (dialog?.kind === "delete") {
            const id = dialog.deck.id;
            run(() => useDeckStore.getState().remove(id));
          }
        }}
        onCancel={() => setDialog(null)}
      >
        {dialog?.kind === "delete" && t("deck.deleteBody", { name: dialog.deck.name })}
      </ConfirmDialog>
    </>
  );

  return {
    dialogs,
    loadYdk,
    newDeck: () => setDialog({ kind: "new" }),
    rename: (deck: DeckListItem) => setDialog({ kind: "rename", deck }),
    duplicate: (deck: DeckListItem) => setDialog({ kind: "duplicate", deck }),
    remove: (deck: DeckListItem) => setDialog({ kind: "delete", deck }),
  };
}
