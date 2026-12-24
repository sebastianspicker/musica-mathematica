import type { CurriculumLessonReader } from "../../curriculum/contracts";
import {
  maximumPortfolioJsonBytes,
  traceCompactionTiers,
  type LearningPortfolioV2,
} from "./schema";
import { capTrace, normalizePortfolio, sameJson } from "./validate";

export type PortfolioNormalizationStatus =
  | "unchanged"
  | "normalized"
  | "compacted"
  | "invalid"
  | "blocked";

export type PreparedPortfolio = Readonly<{
  portfolio?: LearningPortfolioV2;
  json?: string;
  byteLength?: number;
  normalizationStatus: PortfolioNormalizationStatus;
}>;

export function preparePortfolio(
  value: unknown,
  curriculum: CurriculumLessonReader,
): PreparedPortfolio {
  const normalized = normalizePortfolio(value, curriculum);
  if (!normalized) return { normalizationStatus: "invalid" };

  const json = JSON.stringify(normalized);
  const normalizedByteLength = utf8ByteLength(json);
  if (normalizedByteLength <= maximumPortfolioJsonBytes) {
    return {
      portfolio: normalized,
      json,
      byteLength: normalizedByteLength,
      normalizationStatus: sameJson(value, normalized) ? "unchanged" : "normalized",
    };
  }

  let portfolio = normalized;
  for (const traceLimit of traceCompactionTiers) {
    portfolio = withTraceLimit(portfolio, traceLimit);
    const thinned = JSON.stringify(portfolio);
    const byteLength = utf8ByteLength(thinned);
    if (byteLength <= maximumPortfolioJsonBytes) {
      return { portfolio, json: thinned, byteLength, normalizationStatus: "compacted" };
    }
  }

  // Thinner traces were not enough. Deleting runs or lessons is the learner's decision, so nothing is removed here.
  return {
    portfolio: normalized,
    byteLength: normalizedByteLength,
    normalizationStatus: "blocked",
  };
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function withTraceLimit(
  portfolio: LearningPortfolioV2,
  maximumPoints: number,
): LearningPortfolioV2 {
  return {
    ...portfolio,
    attempts: Object.fromEntries(Object.entries(portfolio.attempts).map(([key, attempt]) => [
      key,
      {
        ...attempt,
        trials: attempt.trials.map((trial) => ({
          ...trial,
          trace: capTrace(trial.trace, maximumPoints),
        })),
      },
    ])),
  };
}
