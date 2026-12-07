import {conditions} from './conditions.ts';
import * as actions from './actions.ts';
import {parameterValues, type Layer, type Rule} from './default.ts';

type RuleSubject = Parameters<typeof actions[keyof typeof actions]>[0] | Parameters<typeof conditions[keyof typeof conditions]>[0];

// Rule definitions select the handler and provide its subject and parameters.
const values = (rule: Rule, layer?: Layer) =>
  ({...parameterValues(layer?.params ?? {}), ...parameterValues(rule.params)});

export function applies(rule: Rule, subject: RuleSubject, layer?: Layer) {
  const params = values(rule, layer);
  return rule.enabled && rule.when.every(name => conditions[name](subject as never, params as never));
}

export function apply(rule: Rule, subject: RuleSubject, layer?: Layer) {
  const action = actions[rule.apply as keyof typeof actions];
  return action(subject as never, values(rule, layer) as never, rule.id);
}

export function runRules(layer: Layer, subject: RuleSubject) {
  for (const rule of layer.rules) {
    if (applies(rule, subject, layer)) apply(rule, subject, layer);
  }
}
