// Small example circuits in TapeOut's TAP-02 NAND format, built here so anyone can regenerate them
// byte for byte. Signals: 0 is constant 0, 1 is constant 1, then the inputs, then one signal per gate.
// A gate is 7 bytes: type 0 (NAND), then two 24-bit big-endian signal numbers. The outputs are the
// last gates. `split` is how many inputs, counted from the first, belong to the first person.
function build(nIn, make) {
  const gates = [];
  const nand = (a, b) => { gates.push([a, b]); return 1 + nIn + gates.length; };
  const not = a => nand(a, a), and = (a, b) => not(nand(a, b)), or = (a, b) => nand(not(a), not(b));
  const xnor = (a, b) => { const n = nand(a, b); return not(nand(nand(a, n), nand(b, n))); };
  const input = i => 2 + i;
  // greater(a, b): a > b for two numbers given least significant bit first
  const greater = (a, b) => a.reduce((carry, bit, i) => or(and(bit, not(b[i])), and(xnor(bit, b[i]), carry)), 0);
  const outputs = make({ nand, not, and, or, xnor, input, greater });
  const inverted = outputs.map(not);                            // outputs must be the last gates, in order,
  for (const signal of inverted) not(signal);                   // so invert them all, then invert back
  const netlist = new Uint8Array(gates.length * 7);
  gates.forEach(([a, b], g) => {
    const o = g * 7;
    netlist[o + 1] = a >> 16; netlist[o + 2] = a >> 8 & 255; netlist[o + 3] = a & 255;
    netlist[o + 4] = b >> 16; netlist[o + 5] = b >> 8 & 255; netlist[o + 6] = b & 255;
  });
  return { nIn, nOut: outputs.length, netlist, gates: gates.length };
}
const range = (from, count) => Array.from({ length: count }, (_, i) => from + i);
export const toBits = (value, width) => Array.from({ length: width }, (_, i) => value >> i & 1);

// Buyer's highest price (8 bits) and seller's lowest price (8 bits): is there room for a deal?
export const dealCircuit = build(16, ({ input, greater, not }) => {
  const max = range(0, 8).map(input), min = range(8, 8).map(input);
  return [not(greater(min, max))];
});
// Two numbers (8 bits each): who has more? Neither bit is set when they are equal.
export const compareCircuit = build(16, ({ input, greater }) => {
  const a = range(0, 8).map(input), b = range(8, 8).map(input);
  return [greater(a, b), greater(b, a)];
});
// One yes or no each: the answer is yes only when both said yes.
export const bothCircuit = build(2, ({ input, and }) => [and(input(0), input(1))]);

export const examples = Object.freeze([
  { id: 'deal', circuit: dealCircuit, split: 8, title: 'Is there room for a deal?',
    about: 'A buyer types the most they would pay. A seller types the least they would take. You learn only whether the two overlap.',
    people: ['Buyer', 'Seller'], asks: ['The most you would pay (0 to 255)', 'The least you would take (0 to 255)'], kind: 'number',
    read: out => out[0] ? 'Yes. The buyer’s limit is at or above the seller’s.' : 'No. The buyer’s limit is below the seller’s.',
    spec: (a, b) => [Number(a >= b)] },
  { id: 'compare', circuit: compareCircuit, split: 8, title: 'Who has more?',
    about: 'Each of you types a number: a salary, a score, a bid. You learn who is higher, and not by how much.',
    people: ['First person', 'Second person'], asks: ['Your number (0 to 255)', 'Your number (0 to 255)'], kind: 'number',
    read: out => out[0] ? 'The first person has more.' : out[1] ? 'The second person has more.' : 'You have exactly the same.',
    spec: (a, b) => [Number(a > b), Number(b > a)] },
  { id: 'both', circuit: bothCircuit, split: 1, title: 'Do we both say yes?',
    about: 'Each of you answers yes or no. If either says no, nobody learns what the other said.',
    people: ['First person', 'Second person'], asks: ['Your answer', 'Your answer'], kind: 'yesno',
    read: out => out[0] ? 'Yes. You both said yes.' : 'No. At least one of you said no.',
    spec: (a, b) => [a & b] },
]);
export const netlistHex = circuit => '0x' + Array.from(circuit.netlist, b => b.toString(16).padStart(2, '0')).join('');
