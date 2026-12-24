import { defineDomain } from "../../curriculum/registry";
import { evaluateDescriptiveComparison, evaluateParameterRecovery, evaluateUncertainty } from "./evaluators";
import { measurementInferenceDefinition as definition } from "./lessons";
import { comparisonPresentation, recoveryPresentation, uncertaintyPresentation } from "./presentation";

export const measurementInferenceDomain = defineDomain(definition, {
  "provenance-and-uncertainty": evaluateUncertainty,
  "recovering-parameters": evaluateParameterRecovery,
  "compare-without-grading": evaluateDescriptiveComparison,
}, {
  "provenance-and-uncertainty": uncertaintyPresentation,
  "recovering-parameters": recoveryPresentation,
  "compare-without-grading": comparisonPresentation,
});
