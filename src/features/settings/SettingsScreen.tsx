import { open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { commands } from "../../shared/api/commands";
import type { ExportSettings } from "../../shared/bindings/ExportSettings";
import type { Language } from "../../shared/bindings/Language";
import { useAsync } from "../../shared/hooks/useAsync";
import { useLanguageStore } from "../../shared/i18n/languageStore";
import { Button } from "../../shared/ui/Button";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { Segmented } from "../../shared/ui/Segmented";
import styles from "./SettingsScreen.module.css";

export function SettingsScreen() {
  const { t } = useTranslation();
  const loaded = useAsync(() => commands.exportSettings(), []);
  const [changed, setChanged] = useState<ExportSettings>();
  const [error, setError] = useState<unknown>();
  const settings = changed ?? loaded.data;

  const apply = async (folder: string | null) => {
    try {
      setChanged(await commands.exportFolderSet(folder));
      setError(undefined);
    } catch (reason) {
      setError(reason);
    }
  };
  const change = async () => {
    const folder = await open({
      directory: true,
      multiple: false,
      ...(settings ? { defaultPath: settings.folder } : {}),
      title: t("settings.chooseFolder"),
    });
    if (typeof folder === "string") await apply(folder);
  };

  return (
    <div className={styles.page}>
      <Languages />
      <section className={styles.section} aria-labelledby="settings-export">
        <h2 id="settings-export">{t("settings.export")}</h2>
        <label className={styles.field}>
          <span>{t("settings.folderLabel")}</span>
          <input className={styles.input} readOnly value={settings?.folder ?? ""} />
        </label>
        <div className={styles.buttons}>
          <Button onClick={() => void change()}>{t("settings.change")}</Button>
          <Button onClick={() => commands.revealExport(null).catch(setError)}>
            {t("settings.open")}
          </Button>
          <Button
            className={styles.reset}
            disabled={!settings || settings.isDefault}
            onClick={() => void apply(null)}
          >
            {t("settings.reset")}
          </Button>
        </div>
        <p className={styles.hint}>{t("settings.hint")}</p>
        <ErrorMessage error={error ?? loaded.error} />
      </section>
    </div>
  );
}

const languages: { value: Language; label: string }[] = [
  { value: "it", label: "Italiano" },
  { value: "en", label: "English" },
];

function Languages() {
  const { t } = useTranslation();
  const { ui, cards, change } = useLanguageStore();
  const [error, setError] = useState<unknown>();
  const set = (next: { ui: Language; cards: Language }) =>
    change(next).then(() => setError(undefined), setError);

  return (
    <section className={styles.section} aria-labelledby="settings-language">
      <h2 id="settings-language">{t("settings.language")}</h2>
      <div className={styles.option}>
        <span>{t("settings.interface")}</span>
        <Segmented<Language>
          large
          label={t("settings.interface")}
          value={ui}
          options={languages}
          onChange={(value) => void set({ ui: value, cards })}
        />
      </div>
      <div className={styles.option}>
        <span>{t("settings.cardTexts")}</span>
        <Segmented<Language>
          large
          label={t("settings.cardTexts")}
          value={cards}
          options={languages}
          onChange={(value) => void set({ ui, cards: value })}
        />
      </div>
      <p className={styles.hint}>{t("settings.languageHint")}</p>
      <ErrorMessage error={error} />
    </section>
  );
}
