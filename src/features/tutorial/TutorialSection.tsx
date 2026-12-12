import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../shared/ui/Button";
import styles from "../settings/SettingsScreen.module.css";
import { CHAPTERS } from "./chapterIds";
import { startTutorial, tour, useTourView } from "./tour";

export function TutorialSection() {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState(false);
  const running = useTourView().status === "running";

  useEffect(() => {
    void tour.load().then(() => setLoaded(true));
  }, []);

  const { completed, position } = tour.state;
  const resume = loaded && position && position.chapter !== CHAPTERS[0] ? position.chapter : null;

  return (
    <section className={styles.section} aria-labelledby="settings-tutorial">
      <h2 id="settings-tutorial">{t("tutorial.settings.title")}</h2>
      <p className={styles.hint}>{t("tutorial.settings.hint")}</p>
      <div className={styles.buttons}>
        <Button variant="primary" disabled={running} onClick={() => void startTutorial()}>
          {t("tutorial.settings.start")}
        </Button>
        {resume && (
          <Button disabled={running} onClick={() => void startTutorial({ from: resume })}>
            {t("tutorial.settings.resume", { chapter: t(`tutorial.chapters.${resume}`) })}
          </Button>
        )}
      </div>
      <ol className={styles.chapters}>
        {CHAPTERS.map((id, index) => (
          <li key={id} data-done={completed.includes(id)}>
            <span className={styles.chapterNumber}>{index}</span>
            <span className={styles.chapterTitle}>{t(`tutorial.chapters.${id}`)}</span>
            {completed.includes(id) && (
              <span className={styles.chapterDone}>{t("tutorial.settings.done")}</span>
            )}
            <Button
              variant="ghost"
              disabled={running}
              aria-label={t("tutorial.settings.startOne", {
                chapter: t(`tutorial.chapters.${id}`),
              })}
              onClick={() => void startTutorial({ from: id, only: true })}
            >
              {t("tutorial.settings.play")}
            </Button>
          </li>
        ))}
      </ol>
    </section>
  );
}
