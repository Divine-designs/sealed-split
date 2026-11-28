import { createHash } from 'node:crypto';

// A public reference function, NOT a secure computation implementation.
function checkBits(bits, length) {
  if (!Array.isArray(bits) || bits.length !== length ||
      bits.some(bit => bit !== 0 && bit !== 1)) {
    throw new Error('Expected a fixed-length array of bits');
  }
}

export function selectPackage(alice, bob) {
  if (!Array.isArray(alice) || alice.length < 1 || alice.length > 32) {
    throw new Error('Expected 1..32 packages');
  }
  checkBits(alice, alice.length);
  checkBits(bob, alice.length);
  const index = alice.findIndex((accepted, i) => accepted && bob[i]);
  return index < 0 ? null : index;
}

// TAP-02 NAND-only subset. Signals 0/1 are constants; private inputs follow.
// Input ownership: Alice [0,n), Bob [n,2n).
// Public outputs: [dealFound, selectedPackage0, ..., selectedPackageN-1].
export function compileSelector(n) {
  if (!Number.isInteger(n) || n < 1 || n > 32) throw new Error('Expected 1..32 packages');
  const gates = [];
  const nand = (a, b) => { gates.push([a, b]); return 2 + 2 * n + gates.length - 1; };
  const not = a => nand(a, a);
  const and = (a, b) => not(nand(a, b));
  const or = (a, b) => nand(not(a), not(b));
  let found = 0;
  const chosen = [];
  for (let i = 0; i < n; i++) {
    const common = and(2 + i, 2 + n + i);
    chosen.push(and(common, not(found)));
    found = or(found, common);
  }
  // TAP-02 outputs are the last nOut signals; append identity buffers.
  const outputs = [found, ...chosen];
  // Separate first inversions from second inversions to keep outputs contiguous.
  const inverted = outputs.map(not);
  inverted.forEach(not);
  const netlist = Buffer.alloc(gates.length * 7);
  gates.forEach(([a, b], i) => {
    netlist[i * 7] = 0;
    netlist.writeUIntBE(a, i * 7 + 1, 3);
    netlist.writeUIntBE(b, i * 7 + 4, 3);
  });
  return { nIn: 2 * n, nOut: n + 1, netlist };
}

export function validateCircuit({ nIn, nOut, netlist }) {
  if (!Number.isInteger(nIn) || nIn < 0 || nIn > 65536 ||
      !Number.isInteger(nOut) || nOut < 1 || nOut > 65536) throw new Error('Invalid pins');
  if (!Buffer.isBuffer(netlist) || netlist.length === 0 || netlist.length % 7 ||
      netlist.length > 7 * 100000) throw new Error('Invalid or oversized NAND netlist');
  const gates = netlist.length / 7;
  if (nOut > gates) throw new Error('Outputs must be produced by gates');
  for (let g = 0; g < gates; g++) {
    const off = g * 7;
    if (netlist[off] !== 0) throw new Error('Only NAND is supported; REF/LATCH rejected');
    const limit = 2 + nIn + g;
    if (netlist.readUIntBE(off + 1, 3) >= limit || netlist.readUIntBE(off + 4, 3) >= limit) {
      throw new Error('Future or invalid signal reference');
    }
  }
}

export function evaluatePlain(circuit, inputs) {
  validateCircuit(circuit);
  checkBits(inputs, circuit.nIn);
  const signals = [0, 1, ...inputs];
  for (let off = 0; off < circuit.netlist.length; off += 7) {
    const a = circuit.netlist.readUIntBE(off + 1, 3);
    const b = circuit.netlist.readUIntBE(off + 4, 3);
    signals.push(1 - (signals[a] & signals[b]));
  }
  return signals.slice(-circuit.nOut);
}

export function decodeSelection(outputs) {
  if (!Array.isArray(outputs) || outputs.length < 2) throw new Error('Invalid output');
  checkBits(outputs, outputs.length);
  const [found, ...selected] = outputs;
  const count = selected.reduce((sum, bit) => sum + bit, 0);
  if (count !== found) throw new Error('Inconsistent or non-one-hot output');
  return found ? selected.indexOf(1) : null;
}

export function circuitDigest(circuit) {
  validateCircuit(circuit);
  const metadata = Buffer.alloc(8);
  metadata.writeUInt32BE(circuit.nIn, 0);
  metadata.writeUInt32BE(circuit.nOut, 4);
  return createHash('sha256').update('private-tapeout-lab/circuit/v1\0')
    .update(metadata).update(circuit.netlist).digest('hex');
}

export function bitsOf(value, n) {
  if (!Number.isInteger(n) || n < 1 || n > 32 || !Number.isSafeInteger(value) ||
      value < 0 || value >= 2 ** n) throw new Error('Invalid mask');
  return Array.from({ length: n }, (_, i) => Math.floor(value / 2 ** i) % 2);
}

// Enumerates only information implied by the intended public output.
// This does not analyze a cryptographic transcript or prove protocol security.
export function compatibleCounterpartInputs(own, observed) {
  if (!Array.isArray(own) || own.length < 1 || own.length > 8) throw new Error('Analysis limit: 1..8 packages');
  checkBits(own, own.length);
  if (observed !== null && (!Number.isInteger(observed) || observed < 0 || observed >= own.length)) {
    throw new Error('Invalid observed selection');
  }
  const possible = [];
  for (let mask = 0; mask < 2 ** own.length; mask++) {
    const other = bitsOf(mask, own.length);
    if (selectPackage(own, other) === observed) possible.push(other);
  }
  return possible;
}
