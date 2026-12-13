import { Suspense, useEffect, useState } from "react";
import { Preloaded, preloadable } from "../../shared/ui/preloadable";
import { offerTutorial, useTourView } from "./tour";

export const TutorialScreen = preloadable(() => import("./TutorialView").then((m) => m.default));

/** Always mounted and tiny: the guide and its overlay load apart from the program's start. */
export function TutorialHost() {
  const running = useTourView().status === "running";
  const [used, setUsed] = useState(false);
  if (running && !used) setUsed(true);

  useEffect(() => {
    void offerTutorial();
  }, []);

  return used ? (
    <Suspense fallback={null}>
      <Preloaded screen={TutorialScreen} />
    </Suspense>
  ) : null;
}
