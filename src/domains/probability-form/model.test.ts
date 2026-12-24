import { describe, expect, it } from "vitest";
import { createSeededRandom, entropy, stationaryDistribution, surprisal } from "./model";

describe("stationaryDistribution", () => {
  it("solves an asymmetric two-state chain", () => {
    const [a, b] = stationaryDistribution([[0.9, 0.1], [0.5, 0.5]]);
    expect(a).toBeCloseTo(5 / 6, 6);
    expect(b).toBeCloseTo(1 / 6, 6);
  });
});

describe("information and random numbers", () => {
  it("computes entropy and surprisal in bits", () => {
    expect(entropy([0.5, 0.5])).toBe(1);
    expect(entropy([1, 0])).toBe(0);
    expect(surprisal(0.25)).toBe(2);
  });

  it("keeps the random sequence of a seed", () => {
    const random = createSeededRandom(1);
    expect([random(), random(), random()].map((value) => value.toFixed(6))).toEqual(["0.627074", "0.002736", "0.527447"]);
  });
});
