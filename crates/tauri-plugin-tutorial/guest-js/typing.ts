export interface TypingOptions {
  step: number;
  pauses: Readonly<Record<string, number>>;
}

export const DEFAULT_TYPING: TypingOptions = {
  step: 30,
  pauses: { ";": 70, ":": 70, ".": 120, "!": 120, "?": 120, "…": 180 },
};

/** The pause before the character at `index`, when it follows punctuation that ends a phrase. */
export function pauseBefore(
  text: string,
  index: number,
  options: TypingOptions = DEFAULT_TYPING,
): number | undefined {
  const next = text[index];
  const previous = text[index - 1];
  if (next === undefined || previous === undefined || !/\s/.test(next)) return undefined;
  return options.pauses[previous];
}
