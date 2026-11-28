// Marketing illustration only. No wallet, RPC, private inputs or engine imports.
const $ = id => document.getElementById(id);
const options = [0, 25, 60, 100];
const buyerAccepts = [true, true, true, false];
const providerAccepts = [false, false, true, true];
const draw = $('draw-example'), reset = $('reset-example');
const optionNodes = [...document.querySelectorAll('[data-option]')];
function clearDraw() {
  for (const node of optionNodes) node.removeAttribute('data-selected');
  $('example-result-title').textContent = 'Which option will be selected?';
  $('example-result-copy').textContent = 'Each split has an equal chance. Your choices do not move the draw.';
  document.querySelector('.result-symbol').textContent = '?';
  $('example-result').removeAttribute('data-updated');
  reset.disabled = true;
}
draw.disabled = !globalThis.crypto?.getRandomValues;
if (draw.disabled) $('example-result-copy').textContent = 'Random selection is unavailable in this browser. Only the $60 option is accepted by both example participants.';
draw.addEventListener('click', () => {
  const choice = crypto.getRandomValues(new Uint8Array(1))[0] & 3;
  for (const node of optionNodes) node.dataset.selected = String(Number(node.dataset.option) === choice);
  const matched = buyerAccepts[choice] && providerAccepts[choice];
  $('example-result-title').textContent = matched ? 'A split both sides accept.' : 'No deal at this split.';
  $('example-result-copy').textContent = matched
    ? 'Selected: $60 to the provider, $40 back to the buyer, before fees. In the app, both would now review and separately approve payment.'
    : `Selected: $${options[choice]} to the provider. ${choice === 3 ? 'The buyer' : 'The provider'} would decline. The $60 option still overlaps, but was not selected.`;
  document.querySelector('.result-symbol').textContent = matched ? '✓' : '×';
  $('example-result').dataset.updated = 'true';
  reset.disabled = false;
});
reset.addEventListener('click', clearDraw);

// Theme changes only affect this page visit; no persistent tracking or storage.
const themeButton = $('theme-toggle');
const preference = window.matchMedia('(prefers-color-scheme: dark)');
let explicitTheme;
function showTheme() {
  const dark = explicitTheme ? explicitTheme === 'dark' : preference.matches;
  themeButton.textContent = dark ? 'Light' : 'Dark';
  themeButton.setAttribute('aria-label', `Switch to ${dark ? 'light' : 'dark'} mode`);
}
themeButton.hidden = false;
themeButton.addEventListener('click', () => {
  const dark = explicitTheme ? explicitTheme === 'dark' : preference.matches;
  explicitTheme = dark ? 'light' : 'dark';
  document.documentElement.dataset.theme = explicitTheme;
  showTheme();
});
preference.addEventListener('change', showTheme);
showTheme();

// Content is visible by default. Only enhance when the observer is available.
if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      entry.target.classList.add('is-visible');observer.unobserve(entry.target);
    }
  }, { threshold: .08 });
  const targets = [...document.querySelectorAll('.section-heading, .process-grid li, .principles article, .build-note')];
  for (const node of targets) {
    node.classList.add('reveal');observer.observe(node);
  }
  window.addEventListener('pagehide', () => observer.disconnect());
  window.addEventListener('pageshow', event => {
    if (event.persisted) for (const node of targets) if (!node.classList.contains('is-visible')) observer.observe(node);
  });
}
