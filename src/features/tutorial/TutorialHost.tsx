import { lazy, Suspense, useEffect, useState } from "react";
import { offerTutorial, useTourView } from "./tour";

const TutorialView = lazy(() => import("./TutorialView"));

/** Always mounted and tiny: the guide and its overlay load only once a tutorial starts. */
export function TutorialHost() {
  const running = useTourView().status === "running";
  const [used, setUsed] = useState(false);
  if (running && !used) setUsed(true);

  useEffect(() => {
    void offerTutorial();
  }, []);

  return used ? (
    <Suspense fallback={null}>
      <TutorialView />
    </Suspense>
  ) : null;
}
