/**
 * Deterministic, per-title color gradient — used as the cinematic backdrop
 * for the game-details hero and as a fallback for missing cover art.
 *
 * Returning HSL pairs (deep ink → saturated mid-tone) keeps gradients
 * readable as a hero background regardless of how light the screen is.
 */
export function gradientForTitle(title: string): {
  from: string;
  to: string;
  angle: number;
} {
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    hash = (hash << 5) - hash + title.charCodeAt(i);
    hash |= 0;
  }
  const hue = Math.abs(hash) % 360;
  const angle = 120 + (Math.abs(hash) % 60);
  return {
    from: `hsl(${hue}, 32%, 12%)`,
    to: `hsl(${(hue + 24) % 360}, 56%, 38%)`,
    angle,
  };
}
