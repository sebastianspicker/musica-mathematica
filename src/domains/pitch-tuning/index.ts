import { defineDomain } from "../../curriculum/registry";
import {
  evaluateRatiosLogsCents,
  evaluateTemperamentsAndCommas,
  evaluateTimbreChangesConsonance,
} from "./evaluators";
import { pitchTuningDefinition as definition } from "./lessons";
import {
  ratiosLogsCentsPresentation,
  temperamentsAndCommasPresentation,
  timbreChangesConsonancePresentation,
} from "./presentation";

export const pitchTuningDomain = defineDomain(definition, {
  "ratios-logs-cents": evaluateRatiosLogsCents,
  "temperaments-and-commas": evaluateTemperamentsAndCommas,
  "timbre-changes-consonance": evaluateTimbreChangesConsonance,
}, {
  "ratios-logs-cents": ratiosLogsCentsPresentation,
  "temperaments-and-commas": temperamentsAndCommasPresentation,
  "timbre-changes-consonance": timbreChangesConsonancePresentation,
});
