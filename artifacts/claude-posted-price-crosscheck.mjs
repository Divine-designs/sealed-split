// Independent check with Codex's own TAP-02 validator and evaluator (imported read-only).
import { readFileSync } from "node:fs";
import { validateCircuit, evaluatePlain, circuitDigest } from "/Users/you/Desktop/private-tapeout-lab/src/packages.mjs";
const netlist = Buffer.from(readFileSync(process.argv[2], "utf8").trim().slice(2), "hex");
const circuit = { nIn: 12, nOut: 5, netlist };
validateCircuit(circuit);
let bad = 0;
for (let x = 0; x < 4096; x++) {
  const bits = Array.from({ length: 12 }, (_, i) => (x >> i) & 1);
  const [A, ac, B, bc] = [bits.slice(0, 4), bits.slice(4, 6), bits.slice(6, 10), bits.slice(10, 12)];
  const r = (ac[0] ^ bc[0]) + 2 * (ac[1] ^ bc[1]); const d = A[r] & B[r];
  const want = [d, ...[0, 1, 2, 3].map((i) => (d && i === r ? 1 : 0))];
  if (evaluatePlain(circuit, bits).join("") !== want.join("")) bad++;
}
console.log("Codex validateCircuit: ok | evaluatePlain mismatches on 4096 inputs:", bad);
console.log("circuitDigest:", circuitDigest(circuit));
