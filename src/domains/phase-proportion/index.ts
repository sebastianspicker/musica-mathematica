import { defineDomain } from "../../curriculum/registry";
import {
  evaluateFromBpmToPeriod,
  evaluatePhaseOnTheCircle,
  evaluatePolyrhythmReturnTimes,
} from "./evaluators";
import { phaseProportionDefinition as definition } from "./lessons";
import { fromBpmToPeriodPresentation, phaseOnTheCirclePresentation, polyrhythmPresentation } from "./presentation";

export const phaseProportionDomain = defineDomain(definition, {
  "from-bpm-to-period": evaluateFromBpmToPeriod,
  "polyrhythm-return-times": evaluatePolyrhythmReturnTimes,
  "phase-on-the-circle": evaluatePhaseOnTheCircle,
}, {
  "from-bpm-to-period": fromBpmToPeriodPresentation,
  "polyrhythm-return-times": polyrhythmPresentation,
  "phase-on-the-circle": phaseOnTheCirclePresentation,
});
