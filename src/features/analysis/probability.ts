function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let i = 1; i <= Math.min(k, n - k); i++) result = (result * (n - k + i)) / i;
  return result;
}

/** Hypergeometric chance of at least `min` of `copies` cards in a `hand` drawn from `deck` cards. */
export function atLeast(deck: number, copies: number, hand: number, min = 1): number {
  const drawn = Math.min(hand, deck);
  const total = choose(deck, drawn);
  if (total === 0 || min > copies) return 0;
  let below = 0;
  for (let i = 0; i < min; i++) below += choose(copies, i) * choose(deck - copies, drawn - i);
  return Math.max(0, Math.min(1, 1 - below / total));
}
