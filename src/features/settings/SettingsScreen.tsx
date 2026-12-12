import { open } from "@tauri-apps/plugin-dialog";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { commands } from "../../shared/api/commands";
import type { ExportSettings } from "../../shared/bindings/ExportSettings";
import type { Language } from "../../shared/bindings/Language";
import { useAsync } from "../../shared/hooks/useAsync";
import { usePreferences } from "../../shared/preferences";
import { Button } from "../../shared/ui/Button";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { Segmented } from "../../shared/ui/Segmented";
import { TutorialSection } from "../tutorial/TutorialSection";
import { type UpdateStatus, useUpdateStore } from "../updates/updateStore";
import { BackupsSection } from "./BackupsSection";
import { DataSection } from "./DataSection";
import { InfoSection } from "./InfoSection";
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
      <div className={styles.column}>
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
        <Updates />
      </div>
      <div className={styles.column}>
        <DataSection />
        <InfoSection />
      </div>
      <div className={styles.column}>
        <BackupsSection />
        <TutorialSection />
      </div>
    </div>
  );
}

const languages: { value: Language; label: string }[] = [
  { value: "it", label: "Italiano" },
  { value: "en", label: "English" },
];

function Languages() {
  const { t } = useTranslation();
  const { ui, cards, change } = usePreferences();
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

const icons: Record<UpdateStatus, string> = {
  idle: "M21 12a9 9 0 11-3-6.7L21 8M21 3v5h-5",
  checking: "M21 12a9 9 0 11-3-6.7L21 8M21 3v5h-5",
  upToDate: "M5 12l5 5 9-10",
  available: "M12 4v12M7 11l5 5 5-5M4 20h16",
  installing: "M12 4v12M7 11l5 5 5-5M4 20h16",
  failed:
    "M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
};

function Updates() {
  const { t, i18n } = useTranslation();
  const info = useAsync(() => commands.appInfo(), []);
  const { status, version, checkedAt, progress, check, install } = useUpdateStore();
  const { checkUpdates, change } = usePreferences();
  const when = checkedAt === null ? "" : checkedTime(checkedAt, i18n.language, t);
  const line =
    status === "upToDate"
      ? t("updates.upToDate", { when })
      : status === "available"
        ? t("updates.availableShort", { version })
        : status === "checking"
          ? t("updates.checking")
          : status === "installing"
            ? t("updates.installing", {
                percent: progress === null ? "" : `${Math.round(progress * 100)}%`,
              })
            : status === "failed"
              ? t("updates.failed")
              : t("updates.never");

  return (
    <section className={styles.section} aria-labelledby="settings-updates">
      <h2 id="settings-updates">{t("updates.title")}</h2>
      <div className={styles.update}>
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          aria-hidden="true"
          data-status={status}
        >
          <path d={icons[status]} />
        </svg>
        <span className={styles.updateText}>
          <strong>{t("updates.version", { version: info.data?.version ?? "" })}</strong>
          <span role="status">{line}</span>
        </span>
        {status === "available" ? (
          <Button variant="primary" onClick={() => void install()}>
            {t("updates.install")}
          </Button>
        ) : (
          <Button
            disabled={status === "checking" || status === "installing"}
            onClick={() => void check()}
          >
            {t("updates.checkNow")}
          </Button>
        )}
      </div>
      <div className={styles.option}>
        <span id="updates-auto">{t("updates.atStartup")}</span>
        <button
          type="button"
          role="switch"
          className={styles.switch}
          aria-checked={checkUpdates}
          aria-labelledby="updates-auto"
          onClick={() => void change({ checkUpdates: !checkUpdates })}
        />
      </div>
      <p className={styles.hint}>{t("updates.hint")}</p>
    </section>
  );
}

function checkedTime(at: number, language: string, t: TFunction): string {
  const date = new Date(at);
  const time = new Intl.DateTimeFormat(language === "en" ? "en-GB" : "it-IT", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
  return date.toDateString() === new Date().toDateString()
    ? t("updates.todayAt", { time })
    : new Intl.DateTimeFormat(language === "en" ? "en-GB" : "it-IT").format(date);
}
