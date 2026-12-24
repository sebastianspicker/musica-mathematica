import { defineDomain } from "../../curriculum/registry";
import { evaluateAliasing, evaluateResonance, evaluateTimeVaryingTimbre } from "./evaluators";
import { timbreAcousticsDefinition as definition } from "./lessons";
import { aliasingPresentation, resonancePresentation, timeVaryingTimbrePresentation } from "./presentation";

export const timbreAcousticsDomain = defineDomain(definition, {
  "resonance-modes-partials": evaluateResonance,
  "fourier-windows-aliasing": evaluateAliasing,
  "time-varying-timbre": evaluateTimeVaryingTimbre,
}, {
  "resonance-modes-partials": resonancePresentation,
  "fourier-windows-aliasing": aliasingPresentation,
  "time-varying-timbre": timeVaryingTimbrePresentation,
});
