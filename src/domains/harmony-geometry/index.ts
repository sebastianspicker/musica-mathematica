import { defineDomain } from "../../curriculum/registry";
import { evaluateChordHypotheses, evaluatePitchClass, evaluateVoiceLeading } from "./evaluators";
import { harmonyGeometryDefinition as definition } from "./lessons";
import { chordHypothesesPresentation, pitchClassSymmetryPresentation, voiceLeadingPresentation } from "./presentation";

export const harmonyGeometryDomain = defineDomain(definition, {
  "pitch-class-symmetry": evaluatePitchClass,
  "tonnetz-and-voice-leading": evaluateVoiceLeading,
  "chord-hypotheses": evaluateChordHypotheses,
}, {
  "pitch-class-symmetry": pitchClassSymmetryPresentation,
  "tonnetz-and-voice-leading": voiceLeadingPresentation,
  "chord-hypotheses": chordHypothesesPresentation,
});
