import type { Chapter } from "./tour";

const parts = (version: string) =>
  version
    .split(/[.+-]/)
    .slice(0, 3)
    .map((part) => Number.parseInt(part, 10) || 0);

/** Compares `major.minor.patch` versions: negative, zero or positive like a sort comparator. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [parts(a), parts(b)];
  for (let index = 0; index < 3; index++) {
    const difference = (x[index] ?? 0) - (y[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * The steps brought by the versions after `seen` up to `current`, in their chapters and in the
 * tutorial's order, so a user who skipped releases sees the news of all of them in one go.
 */
export function newsSince(chapters: readonly Chapter[], seen: string, current: string): Chapter[] {
  const fresh = (since: string | undefined) =>
    since !== undefined && compareVersions(since, seen) > 0 && compareVersions(since, current) <= 0;
  return chapters.flatMap((chapter) => {
    const steps = fresh(chapter.since)
      ? chapter.steps
      : chapter.steps.filter((step) => fresh(step.since));
    return steps.length > 0 ? [{ ...chapter, steps }] : [];
  });
}
