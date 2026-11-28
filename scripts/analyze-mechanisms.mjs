import { writeFile } from 'node:fs/promises';
import { analyzeMechanisms } from '../src/mechanism-analysis.mjs';
const report = analyzeMechanisms(5);
await writeFile(new URL('../artifacts/mechanism-analysis.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
for (const [name, rule] of Object.entries(report.rules)) {
  console.log(name, Object.fromEntries(Object.entries(rule.roles).map(([role, data]) => [role, {
    successfulViews: data.successfulViews,
    identifiesCounterpartyThreshold: data.successfulViewsIdentifyingThreshold,
  }])));
}
console.log(report.interpretation);
