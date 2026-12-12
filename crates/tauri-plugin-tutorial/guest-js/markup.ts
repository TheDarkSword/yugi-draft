export interface Segment {
  text: string;
  strong: boolean;
}

/** Splits `**names**` out of a bubble text, so buttons and options the guide mentions stand out. */
export function parseEmphasis(text: string): Segment[] {
  return text
    .split("**")
    .map((part, index) => ({ text: part, strong: index % 2 === 1 }))
    .filter((segment) => segment.text.length > 0);
}

export const plainText = (segments: readonly Segment[]): string =>
  segments.map((segment) => segment.text).join("");
