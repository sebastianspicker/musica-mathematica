/** Pitch-class names and chord scores shared by the chord lesson and the audio analysis. */
export const pitchClassNames = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"] as const;

export type TriadQuality = "major" | "minor";

export type ChordCandidate = Readonly<{
  rootPitchClass: number | null;
  quality: TriadQuality | "no-chord";
  label: string;
  score: number;
}>;

export function cosineSimilarity(left: readonly number[], right: readonly number[]): number {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    leftNorm += left[index] * left[index];
    rightNorm += right[index] * right[index];
  }
  return leftNorm > 0 && rightNorm > 0 ? dot / Math.sqrt(leftNorm * rightNorm) : 0;
}

/** Pitch classes of a triad in the order root, third, fifth. */
export function triadPitchClasses(rootPitchClass: number, quality: TriadQuality): number[] {
  return [rootPitchClass, (rootPitchClass + (quality === "major" ? 4 : 3)) % 12, (rootPitchClass + 7) % 12];
}

/** Expected energy per pitch class: root 1, third 0.8, fifth 0.7 and a little everywhere else. */
export function triadTemplate(rootPitchClass: number, quality: TriadQuality): number[] {
  const template = Array.from({ length: 12 }, () => 0.05);
  const [root, third, fifth] = triadPitchClasses(rootPitchClass, quality);
  template[root] = 1;
  template[third] = 0.8;
  template[fifth] = 0.7;
  return template;
}

/** 1 when the energy is spread evenly over all pitch classes, falling as it gathers on a few. Expects a chroma that sums to 1. */
export function noChordScore(chroma: readonly number[]): number {
  const dispersion = Math.sqrt(chroma.reduce((sum, value) => sum + (value - 1 / 12) ** 2, 0));
  return 1 - Math.min(1, dispersion * 2);
}

/** Scores from 0 to 1 for the 24 major and minor triads and for "No chord", unranked. Expects a chroma that sums to 1. */
export function scoreChords(chroma: readonly number[]): ChordCandidate[] {
  const triads = Array.from({ length: 12 }, (_, root) =>
    (["major", "minor"] as const).map((quality) => ({
      rootPitchClass: root,
      quality,
      label: `${pitchClassNames[root]} ${quality}`,
      score: cosineSimilarity(chroma, triadTemplate(root, quality)),
    })),
  ).flat();
  return [...triads, { rootPitchClass: null, quality: "no-chord", label: "No chord", score: noChordScore(chroma) }];
}
