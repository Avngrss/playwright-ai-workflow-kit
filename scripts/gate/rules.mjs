/**
 * Core's gate rules in the order `qa:gate` runs them (scripts/gate/check.mjs), each as `rule(files, report, ctx)`; the
 * language pack's own rules (`pack.gateRules`) run after them. One list for the gate and for what it refuses
 * (`npm run qa:rules`, said.mjs), so a rule added here without its line fails `npm run kit:test`.
 */
import { adviceRules } from "./advice.mjs";
import { agentRules } from "./agents.mjs";
import { caseRules } from "./cases.mjs";
import { layoutRules } from "./layout.mjs";
import { leftoverRules } from "./leftovers.mjs";
import { pointerRules } from "./pointers.mjs";
import { repeatRules } from "./repeats.mjs";
import { routeRules } from "./routes.mjs";
import { specRules } from "./specs.mjs";
import { supportRules } from "./support.mjs";

export const coreRules = [...layoutRules, ...specRules, ...supportRules, ...repeatRules, ...caseRules, ...routeRules, ...pointerRules, ...agentRules, ...leftoverRules, ...adviceRules];
