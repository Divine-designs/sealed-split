// Pure conversion of TAP-02's NAND-only subset into the backend's Bristol format.
// No secrets, crypto implementation, or user input logging belongs in this layer.
export function toBristol(circuit, copies = 1) {
  const { nIn, nOut, netlist } = circuit;
  if (nIn !== 12 || nOut !== 5 || !(netlist instanceof Uint8Array) ||
      netlist.length === 0 || netlist.length % 7 || netlist.length > 700000 ||
      !Number.isInteger(copies) || copies < 1 || copies > 64) throw new Error('Unsupported circuit/layout');
  const count = netlist.length / 7;
  if (count < nOut) throw new Error('Invalid output count');
  const read24 = off => netlist[off] * 65536 + netlist[off + 1] * 256 + netlist[off + 2];
  const nand = [];
  for (let i = 0; i < count; i++) {
    const off = i * 7, a = read24(off + 1), b = read24(off + 4);
    if (netlist[off] !== 0 || a >= 2 + nIn + i || b >= 2 + nIn + i) throw new Error('Unsupported gate or signal');
    nand.push([a, b]);
  }
  const perParty = nIn / 2 * copies, totalInputs = nIn * copies;
  const gates = [];
  const gate = (op, ...inputs) => {
    const output = totalInputs + gates.length;
    gates.push({ op, inputs, output });
    return output;
  };
  // Bristol has no constant opcode: x XOR x = 0; INV 0 = 1.
  const zero = gate('XOR', 0, 0), one = gate('INV', zero);
  const selected = [];
  for (let copy = 0; copy < copies; copy++) {
    const wires = [zero, one];
    for (let party = 0; party < 2; party++) for (let i = 0; i < 6; i++) {
      wires.push(party * perParty + copy * 6 + i);
    }
    for (const [a, b] of nand) wires.push(gate('INV', gate('AND', wires[a], wires[b])));
    selected.push(...wires.slice(-nOut));
  }
  // Backend outputs must be consecutive final wires, regardless of gate expansion.
  selected.forEach(wire => gate('XOR', wire, zero));
  const wireCount = totalInputs + gates.length;
  const outputCount = nOut * copies;
  const bristol = `${gates.length} ${wireCount}\n${perParty} ${perParty} ${outputCount}\n\n` +
    gates.map(g => `${g.inputs.length} 1 ${g.inputs.join(' ')} ${g.output} ${g.op}`).join('\n') + '\n';
  const buffer = new ArrayBuffer(20 + gates.reduce((size, g) => size + 1 + 4 * (g.inputs.length + 1), 0));
  const view = new DataView(buffer);
  let offset = 0;
  const w32 = x => { view.setUint32(offset, x, true); offset += 4; };
  [gates.length, wireCount, perParty, perParty, outputCount].forEach(w32);
  for (const g of gates) {
    view.setUint8(offset++, { INV: 0, XOR: 1, AND: 2 }[g.op]);
    g.inputs.forEach(w32); w32(g.output);
  }
  return { bristol, binary: new Uint8Array(buffer), gates, wireCount,
    inputBitsPerParty: [perParty, perParty], outputCount, copies };
}

export function evaluateBristolPlain(compiled, inputs) {
  const inputCount = compiled.inputBitsPerParty.reduce((a, b) => a + b);
  if (inputs.length !== inputCount || Array.from(inputs).some(x => x !== 0 && x !== 1)) throw new Error('Invalid bits');
  const wires = [...inputs];
  for (const { op, inputs: indices, output } of compiled.gates) {
    if (output !== wires.length || indices.some(i => i < 0 || i >= wires.length)) throw new Error('Invalid gate');
    const [a, b] = indices.map(i => wires[i]);
    wires.push(op === 'INV' ? 1 - a : op === 'AND' ? a & b : a ^ b);
  }
  return wires.slice(-compiled.outputCount);
}
