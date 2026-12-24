import { defineDomain } from "../../curriculum/registry";
import {
  evaluateDelayJitterTopology,
  evaluateExternalPulseOrPeerAdaptation,
  evaluateLockInAndOrder,
} from "./evaluators";
import { ensembleDynamicsDefinition as definition } from "./lessons";
import { clickPresentation, delayPresentation, lockInPresentation } from "./presentation";

export const ensembleDynamicsDomain = defineDomain(definition, {
  "lock-in-and-order": evaluateLockInAndOrder,
  "delay-jitter-topology": evaluateDelayJitterTopology,
  "external-pulse-or-peer-adaptation": evaluateExternalPulseOrPeerAdaptation,
}, {
  "lock-in-and-order": lockInPresentation,
  "delay-jitter-topology": delayPresentation,
  "external-pulse-or-peer-adaptation": clickPresentation,
});
