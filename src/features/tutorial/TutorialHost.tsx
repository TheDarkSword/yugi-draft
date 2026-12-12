import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { type GuideVoice, type RunningView, TutorialOverlay } from "tauri-plugin-tutorial/react";
import { offerTutorial, tour } from "./tour";
import { Vael } from "./Vael";

const guide = ({ speaking, paused }: GuideVoice) => <Vael speaking={speaking} paused={paused} />;

export function TutorialHost() {
  const { t } = useTranslation();

  useEffect(() => {
    void offerTutorial();
  }, []);

  const labels = useMemo(
    () => ({
      next: t("tutorial.next"),
      finish: t("tutorial.finish"),
      skip: t("tutorial.skip"),
      exit: t("tutorial.exit"),
      progress: (view: RunningView) =>
        view.chapter.title
          ? t("tutorial.progress", {
              chapter: view.chapter.title,
              step: view.stepIndex + 1,
              steps: view.chapter.steps.length,
            })
          : "",
    }),
    [t],
  );

  return <TutorialOverlay tour={tour} name="Vael" labels={labels} guide={guide} />;
}
