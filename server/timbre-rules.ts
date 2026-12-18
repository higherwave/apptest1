// Harmonic's core rules, pack 1.0: what a rendered prototype is checked against. The rules themselves live in the design rules package
// (@higherwave/design-rules, pinned in vendor/design-rules by npm run rules:sync), so the app, the design-rules command, the MCP servers and a
// team's CI runner can never disagree. Change a rule there, never here. This file only names what the app uses.
//
// A rule is a pure function of a "snapshot" (facts a browser read off the page: colors, sizes, names, never the words on it). Reading the
// snapshot is the app's job (timbre-collect.ts).
export {
  RULE_PACK,
  CORE_RULES,
  RULE_SET,
  RULE_GROUPS,
  flagFor,
  ruleFor,
  unifiedIdOf,
  type Flag,
  type UnifiedRule,
  TEMPLATES,
  evaluate,
  checkRuleParams,
  runCustom,
  type Severity,
  type TextFact,
  type ControlFact,
  type Snapshot,
  type RuleDef,
  type Finding,
  type CheckResult,
  type Param,
  type Template,
  type CustomRule,
  type Extra,
} from '@higherwave/design-rules'
