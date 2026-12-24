import { describe, expect, it } from "vitest";
import { cosineSimilarity, noChordScore, scoreChords, triadTemplate } from "./chroma";

const chromaOf = (...pitchClasses: number[]) => Array.from({ length: 12 }, (_, index) => (pitchClasses.includes(index) ? 1 / pitchClasses.length : 0));
const scoreOf = (chroma: number[], label: string) => scoreChords(chroma).find((candidate) => candidate.label === label)?.score;

describe("chroma scores", () => {
  it("compares proportions, not size", () => {
    expect(cosineSimilarity([3, 0], [5, 0])).toBe(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
    expect(cosineSimilarity([1, 1], [1, 0])).toBeCloseTo(Math.SQRT1_2, 12);
    expect(cosineSimilarity([0, 0], [1, 0])).toBe(0);
  });

  it("puts root, third and fifth of a template in the right places", () => {
    expect(triadTemplate(9, "minor")).toEqual([0.8, 0.05, 0.05, 0.05, 0.7, 0.05, 0.05, 0.05, 0.05, 1, 0.05, 0.05]);
    expect(triadTemplate(2, "major")).toEqual([0.05, 0.05, 1, 0.05, 0.05, 0.05, 0.8, 0.05, 0.05, 0.7, 0.05, 0.05]);
  });

  it("scores a C major triad by the energy its templates share with it", () => {
    // Template length: sqrt(1 + 0.64 + 0.49 + 9 x 0.0025) = 1.46714; chroma length 1 / sqrt(3).
    const triad = chromaOf(0, 4, 7);
    const expected = (shared: number) => shared / Math.sqrt(3) / Math.sqrt(2.1525);

    expect(scoreOf(triad, "C major")).toBeCloseTo(expected(1 + 0.8 + 0.7), 12);
    expect(scoreOf(triad, "E minor")).toBeCloseTo(expected(1 + 0.8 + 0.05), 12);
    expect(scoreOf(triad, "C minor")).toBeCloseTo(expected(1 + 0.7 + 0.05), 12);
    expect(scoreOf(triad, "A minor")).toBeCloseTo(expected(0.8 + 0.7 + 0.05), 12);
  });

  it("calls even energy no chord", () => {
    expect(noChordScore(Array.from({ length: 12 }, () => 1 / 12))).toBe(1);
    // Distance of a triad from even energy: sqrt(3 x 0.25^2 + 9 / 144) = 0.5.
    expect(noChordScore(chromaOf(0, 4, 7))).toBeCloseTo(0, 12);
    expect(scoreChords(chromaOf(0))).toHaveLength(25);
  });
});
