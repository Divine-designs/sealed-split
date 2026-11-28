// Public-output analysis only. No cryptography and no customer probability model.
// A buyer accepts provider payouts at indices <= maximum (-1 accepts nothing).
// A provider accepts payouts at indices >= minimum (n accepts nothing).
export function analyzeMechanisms(n = 5) {
  if (!Number.isInteger(n) || n < 2 || n > 16) throw new Error('Expected 2..16 packages');
  const ascending = Array.from({ length: n }, (_, i) => i);
  const center = [...ascending].sort((a, b) => Math.abs(a - (n - 1) / 2) - Math.abs(b - (n - 1) / 2) || a - b);
  const outputs = (rule, maximum, minimum) => {
    const common = ascending.filter(i => i <= maximum && i >= minimum);
    if (!common.length) return [null];
    if (rule === 'hidden-random-choice') return common;
    const order = rule === 'ascending' ? ascending : center;
    return [order.find(i => common.includes(i))];
  };
  const result = {};
  for (const rule of ['ascending', 'center-first', 'hidden-random-choice']) {
    const roles = {};
    for (const role of ['buyer', 'provider']) {
      const domain = Array.from({ length: n + 1 }, (_, i) => role === 'buyer' ? i - 1 : i);
      const otherDomain = Array.from({ length: n + 1 }, (_, i) => role === 'buyer' ? i : i - 1);
      const views = [];
      for (const own of domain) for (const observed of [null, ...ascending]) {
        const possible = otherDomain.filter(other => outputs(rule,
          role === 'buyer' ? own : other, role === 'buyer' ? other : own).includes(observed));
        if (possible.length) views.push({ own, observed, possible, identifiesThreshold: possible.length === 1 });
      }
      roles[role] = {
        successfulViews: views.filter(v => v.observed !== null).length,
        successfulViewsIdentifyingThreshold: views.filter(v => v.observed !== null && v.identifiesThreshold).length,
        noMatchViews: views.filter(v => v.observed === null).length,
        noMatchViewsIdentifyingThreshold: views.filter(v => v.observed === null && v.identifiesThreshold).length,
        views,
      };
    }
    result[rule] = {
      status: rule === 'ascending' ? 'Existing diagnostic baseline, not an approved product rule' : 'Analysis only; not implemented in private backend',
      publicOrder: rule === 'hidden-random-choice' ? null : rule === 'ascending' ? ascending : center,
      roles,
    };
  }
  return { packages: n, interpretation: 'Counts of distinct reachable own-input/output views, not frequencies or privacy guarantees.',
    assumption: 'Monotone declared preferences; randomized rule exposes only the chosen option, not its hidden random coins.',
    limitations: [
      'Cryptographic transcripts, side channels and repeated attempts are not modeled.',
      'Hidden random choice can still identify a threshold, especially at boundaries.',
      'Its support sets do not measure Bayesian inference; output probabilities can shift beliefs.',
      'Publicly revealing a random priority order also reveals why earlier choices lost; this model does not apply to that protocol.',
      'Hidden unbiased randomness, input binding and selective-abort handling remain engineering work.',
      'Declared thresholds need not be truthful valuations.'
    ], rules: result };
}
