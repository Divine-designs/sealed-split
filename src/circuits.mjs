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


// ---- questions -----------------------------------------------------------------------------------
// A question is a short list of terms two people check together. A number term fits when one
// person's number is at least the other's (a buyer's most against a seller's least). A yes term
// fits when both say yes. The whole list becomes one NAND circuit, the same bytes for both people.
export const NUMBER_BITS = 20, NUMBER_MAX = (1 << NUMBER_BITS) - 1, MAX_TERMS = 6;
const text = (value, limit, name) => {
  // no control characters, and none that reorder or hide text (direction overrides, zero-width)
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(value)) throw new Error('Invalid ' + name);
  return value.trim();
};
export function checkQuestion(q) {
  if (!q || q.v !== 1 || !Array.isArray(q.terms) || q.terms.length < 1 || q.terms.length > MAX_TERMS ||
      !Array.isArray(q.people) || q.people.length !== 2 || !['all', 'terms'].includes(q.show)) throw new Error('Invalid question');
  return Object.freeze({ v: 1, title: text(q.title, 80, 'title'), people: Object.freeze(q.people.map(p => text(p, 30, 'name'))), show: q.show,
    terms: Object.freeze(q.terms.map(t => {
      if (!t || !['number', 'yes'].includes(t.type) || !Array.isArray(t.asks) || t.asks.length !== 2) throw new Error('Invalid term');
      if (t.type === 'number' && !['first', 'second'].includes(t.atLeast)) throw new Error('Invalid term');
      return Object.freeze({ label: text(t.label, 60, 'term'), type: t.type, ...(t.type === 'number' ? { atLeast: t.atLeast } : {}),
        asks: Object.freeze(t.asks.map(a => text(a, 90, 'prompt'))) });
    })) });
}
const widths = q => q.terms.map(t => t.type === 'yes' ? 1 : NUMBER_BITS);
// Inputs: the first person's terms in order, then the second person's. Outputs: one bit per term,
// or a single bit when the question only shows whether everything fits.
export function questionCircuit(question) {
  const q = checkQuestion(question), w = widths(q), split = w.reduce((a, b) => a + b, 0);
  const circuit = build(2 * split, ({ input, greater, not, and }) => {
    let at = 0;
    const fits = q.terms.map((t, i) => {
      const a = range(at, w[i]).map(input), b = range(split + at, w[i]).map(input); at += w[i];
      return t.type === 'yes' ? and(a[0], b[0]) : t.atLeast === 'first' ? not(greater(b, a)) : not(greater(a, b));
    });
    return q.show === 'terms' ? fits : [fits.reduce((x, y) => and(x, y))];
  });
  return { ...circuit, split };
}
// One person's answers (numbers, or 1 and 0 for yes and no) as the bits the circuit expects.
export function answerBits(question, values) {
  const q = checkQuestion(question);
  if (!Array.isArray(values) || values.length !== q.terms.length) throw new Error('Answer every term');
  return q.terms.flatMap((t, i) => {
    const v = values[i], top = t.type === 'yes' ? 1 : NUMBER_MAX;
    if (!Number.isInteger(v) || v < 0 || v > top) throw new Error(t.type === 'yes' ? `Choose yes or no for "${t.label}".` : `"${t.label}" needs a whole number from 0 to ${NUMBER_MAX.toLocaleString('en-US')}.`);
    return toBits(v, t.type === 'yes' ? 1 : NUMBER_BITS);
  });
}
// The rule in ordinary code, for tests and for nothing else.
export function questionRule(question, a, b) {
  const q = checkQuestion(question);
  const fits = q.terms.map((t, i) => Number(t.type === 'yes' ? a[i] === 1 && b[i] === 1 : t.atLeast === 'first' ? a[i] >= b[i] : b[i] >= a[i]));
  return q.show === 'terms' ? fits : [Number(fits.every(Boolean))];
}
// How a term is decided, in words chosen here and never by the person who wrote the terms.
export function termRule(question, index) {
  const q = checkQuestion(question), t = q.terms[index], [first, second] = q.people;
  return t.type === 'yes' ? 'Fits when you both say yes.' : t.atLeast === 'first' ? `Fits when the number from ${first} is at least the number from ${second}.` : `Fits when the number from ${second} is at least the number from ${first}.`;
}
export function readQuestion(question, output) {
  const q = checkQuestion(question), all = output.every(bit => bit === 1);
  const onlyYes = q.terms.every(t => t.type === 'yes');
  return { fits: all, headline: onlyYes ? (all ? 'Yes. You both said yes.' : 'No. At least one of you said no.')
      : all ? 'Every term fits. There is room for a deal.' : 'Not as things stand. At least one term does not fit.',
    terms: q.show === 'terms' ? q.terms.map((t, i) => ({ label: t.label, fits: output[i] === 1 })) : null };
}
const number = (label, atLeast, first, second) => ({ label, type: 'number', atLeast, asks: [first, second] });
export const templates = Object.freeze([
  { id: 'freelance', about: 'A client and a freelancer check fee, deadline and upfront payment before anyone names a number.',
    question: { v: 1, title: 'Can we agree on this project?', people: ['Client', 'Freelancer'], show: 'all', terms: [
      number('Project fee (USDT)', 'first', 'The most you would pay', 'The least you would take'),
      number('Days to deliver', 'first', 'The longest you can wait', 'The fewest days you need'),
      number('Paid upfront (%)', 'first', 'The most you would pay upfront', 'The least you need upfront')] } },
  { id: 'otc', about: 'A buyer and a seller of a token check price, size and settlement time without moving the market.',
    question: { v: 1, title: 'Can we do this trade?', people: ['Buyer', 'Seller'], show: 'all', terms: [
      number('Price per token (USDT cents)', 'first', 'The most you would pay', 'The least you would take'),
      number('Tokens in the trade', 'second', 'The fewest worth your time', 'The most you would sell'),
      number('Hours to settle', 'first', 'The longest you would wait', 'The fewest hours you need')] } },
  { id: 'job', about: 'An employer and a candidate check pay and conditions before the first interview.',
    question: { v: 1, title: 'Is this job worth both our time?', people: ['Employer', 'Candidate'], show: 'all', terms: [
      number('Yearly salary (USD)', 'first', 'The most you can pay', 'The least you would accept'),
      number('Paid days off per year', 'first', 'The most you offer', 'The fewest you need'),
      number('Days a week from home', 'first', 'The most you allow', 'The fewest you need')] } },
  { id: 'intro', about: 'Two people each say privately whether they want to go ahead. If you say yes and they say no, they never learn you said yes.',
    question: { v: 1, title: 'Do we both want to go ahead?', people: ['First person', 'Second person'], show: 'all', terms: [
      { label: 'Go ahead', type: 'yes', asks: ['Do you want to go ahead?', 'Do you want to go ahead?'] }] } },
]);
export const netlistHex = circuit => '0x' + Array.from(circuit.netlist, b => b.toString(16).padStart(2, '0')).join('');
