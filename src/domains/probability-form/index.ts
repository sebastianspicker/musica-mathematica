import { defineDomain } from "../../curriculum/registry";
import { evaluateInformation, evaluateMarkov, evaluateSeededChance } from "./evaluators";
import { probabilityFormDefinition as definition } from "./lessons";
import { entropyPresentation, markovPresentation, seededChancePresentation } from "./presentation";

export const probabilityFormDomain = defineDomain(definition, {
  "seeded-chance": evaluateSeededChance,
  "markov-memory": evaluateMarkov,
  "entropy-surprisal-form": evaluateInformation,
}, {
  "seeded-chance": seededChancePresentation,
  "markov-memory": markovPresentation,
  "entropy-surprisal-form": entropyPresentation,
});
