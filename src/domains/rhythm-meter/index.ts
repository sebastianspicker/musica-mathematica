import { defineDomain } from "../../curriculum/registry";
import {
  evaluateAutocorrelationSpectrumMeter,
  evaluateCyclesAndEuclideanRhythm,
  evaluateRecordedOnsetHypotheses,
} from "./evaluators";
import { rhythmMeterDefinition as definition } from "./lessons";
import { autocorrelationPresentation, cyclesPresentation, recordedOnsetPresentation } from "./presentation";

export const rhythmMeterDomain = defineDomain(definition, {
  "cycles-and-euclidean-rhythm": evaluateCyclesAndEuclideanRhythm,
  "autocorrelation-spectrum-meter": evaluateAutocorrelationSpectrumMeter,
  "recorded-onset-hypotheses": evaluateRecordedOnsetHypotheses,
}, {
  "cycles-and-euclidean-rhythm": cyclesPresentation,
  "autocorrelation-spectrum-meter": autocorrelationPresentation,
  "recorded-onset-hypotheses": recordedOnsetPresentation,
});
