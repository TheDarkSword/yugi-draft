import { useAppStore } from "./appStore";

/** Whether the active profile is a Draft one, outside any Progression Series. */
export const isDraftProfile = () => useAppStore.getState().profile?.kind === "draft";

export function useDraftProfile(): boolean {
  return useAppStore((state) => state.profile?.kind === "draft");
}
