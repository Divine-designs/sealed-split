import { mkdir, writeFile } from 'node:fs/promises';
import { bitsOf, circuitDigest, compileSelector, compatibleCounterpartInputs,
  decodeSelection, evaluatePlain } from '../src/packages.mjs';

const directory = new URL('../artifacts/', import.meta.url);
await mkdir(directory, { recursive: true });
const n = 4;
const circuit = compileSelector(n);
const histogram = {};
let uniqueInferenceViews = 0, reachableViews = 0;
for (let a = 0; a < 2 ** n; a++) {
  for (const output of [null, 0, 1, 2, 3]) {
    const count = compatibleCounterpartInputs(bitsOf(a, n), output).length;
    if (!count) continue;
    reachableViews++;
    if (count === 1) uniqueInferenceViews++;
    histogram[count] = (histogram[count] ?? 0) + 1;
  }
}
const alice = [1, 1, 0, 0], bob = [0, 1, 1, 0];
const result = decodeSelection(evaluatePlain(circuit, [...alice, ...bob]));
const report = {
  status: 'PLAIN_REFERENCE_ONLY_NOT_PRIVATE_COMPUTATION',
  rule: 'First mutually acceptable package in a public, pre-agreed order',
  packages: n,
  circuit: { nIn: circuit.nIn, nOut: circuit.nOut, gateCount: circuit.netlist.length / 7,
    netlistBytes: circuit.netlist.length, digestAlgorithm: 'SHA-256, domain and pins bound',
    digest: circuitDigest(circuit), chainVerified: false, deployed: false },
  syntheticExample: { alice, bob, selectedPackageIndex: result,
    possibleBobInputsGivenAliceAndOutput: compatibleCounterpartInputs(alice, result) },
  outputInference: { reachableViews, uniqueInferenceViews,
    histogramByNumberOfPossibleCounterpartyInputs: histogram,
    warning: 'Counts are possible views, not user probabilities. Some outputs reveal the entire other mask.' },
  monetarySplitWarning: 'If packages increase in provider payout and both sides have monotone price preferences, first-match reveals the provider minimum tick on every deal. This rule is a diagnostic baseline, not approved product pricing.',
  unresolved: ['real OT', 'malicious security', 'authenticated two-party transport',
    'binding execution to a signed session', 'settlement authorization', 'buyer validation']
};
await writeFile(new URL('selector-4.tapnet.hex', directory), `0x${circuit.netlist.toString('hex')}\n`);
await writeFile(new URL('experiment.json', directory), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
