// Shared E2E helpers.
const { chromium } = require('playwright');
const B = process.env.BASE || 'http://localhost:3100';
let browser; const pages = {};
const results = []; let cur = '';
async function as(user) {
  browser ??= await chromium.launch();
  if (!pages[user]) { const ctx = await browser.newContext({ locale: 'ar', viewport: { width: 1400, height: 900 } }); await ctx.addCookies([{ name: 'sd_user', value: user, url: B }]); pages[user] = await ctx.newPage(); }
  return pages[user];
}
async function go(p, path) { const r = await p.goto(B + path, { waitUntil: 'domcontentloaded' }); const body = await p.locator('body').innerText(); if (r.status() !== 200 || /could not be found/.test(body)) throw new Error(`GET ${path} -> ${r.status()}${/could not be found/.test(body) ? ' (404 page)' : ''}`); return body; }
async function fillForm(form, fills) {
  for (const [name, v] of Object.entries(fills)) {
    const el = form.locator(`[name="${name}"]`).first();
    const tag = await el.evaluate(e => e.tagName + ':' + (e.type || ''));
    if (tag.startsWith('SELECT')) await el.selectOption(v);
    else if (tag.endsWith(':file')) await el.setInputFiles(v);
    else if (tag.endsWith(':checkbox')) { if (v) await el.check(); else await el.uncheck(); }
    else await el.fill(String(v));
  }
}
/** Submit the form that holds button `btn` (exact text), optionally scoped by `within` text. Returns flash text. */
async function act(p, btn, fills = {}, opts = {}) {
  let forms = p.locator('form').filter({ has: p.locator(`button:text-is("${btn}")`) });
  if (opts.has) forms = forms.filter({ has: p.locator(opts.has) });
  const n = await forms.count(); if (!n) throw new Error(`no form with button "${btn}" on ${p.url()}`);
  const form = forms.nth(opts.nth ?? 0);
  await fillForm(form, fills);
  const resp = p.waitForResponse(r => r.request().method() === 'POST', { timeout: 30000 });
  await form.locator(`button:text-is("${btn}")`).first().click();
  await resp; await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(300);
  const flash = await p.locator('[role=status]').first().innerText().catch(() => '');
  const err = await p.locator('[role=status] .text-red-800').count();
  if (err && !opts.expectError) throw new Error(`"${btn}" failed: ${flash}`);
  return flash;
}
async function step(name, fn) {
  try { const r = await fn(); results.push({ wf: cur, name, ok: true, info: r ?? '' }); console.log('  ✔', name, r ? `— ${String(r).slice(0, 120)}` : ''); return r; }
  catch (e) { results.push({ wf: cur, name, ok: false, info: e.message }); console.log('  ✘', name, '—', e.message.split('\n')[0]); return undefined; }
}
function wf(name) { cur = name; console.log('\n■', name); }
async function done() { if (browser) await browser.close(); const bad = results.filter(r => !r.ok); console.log(`\nRESULT ${results.length - bad.length}/${results.length} steps passed`); require('fs').writeFileSync(__dirname + '/e2e-results.json', JSON.stringify(results, null, 1)); }
async function dump(p) { return p.$$eval('form', fs => fs.map((f, i) => i + ' ' + [...f.querySelectorAll('button')].map(x => x.innerText.trim()).join('|') + ' :: ' + [...f.querySelectorAll('input,select,textarea')].filter(i => !(i.name || '').startsWith('$ACTION') && i.name).map(i => `${i.name}${i.type === 'hidden' ? '=' + i.value : ''}${i.required ? '*' : ''}${i.tagName === 'SELECT' ? '[' + [...i.options].slice(0, 8).map(o => o.value).join('|') + ']' : ''}`).join(' ')).join('\n')); }
module.exports = { B, as, go, act, step, wf, done, dump, fillForm };
