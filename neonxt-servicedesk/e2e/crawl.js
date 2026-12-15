// BFS crawl of every same-origin link for several users; report non-200 / 404 / error pages.
const { chromium } = require('playwright');
const B = process.env.BASE || 'http://localhost:3100';
const users = ['u-admin', 'u-itmgr', 'u-sp1', 'u-emp1', 'u-audit', 'u-hr'];
(async () => {
  const b = await chromium.launch(); const bad = []; let total = 0;
  for (const u of users) {
    const ctx = await b.newContext({ locale: 'ar' });
    await ctx.addCookies([{ name: 'sd_user', value: u, url: B }]);
    const p = await ctx.newPage();
    const seen = new Set(); const q = ['/'];
    const norm = (h) => { try { const x = new URL(h, B); if (x.origin !== new URL(B).origin) return null; if (x.pathname.startsWith('/api/logout') || x.pathname.startsWith('/api/lang') || x.pathname.startsWith('/api/req')) return null; return x.pathname + x.search; } catch { return null; } };
    while (q.length && seen.size < 600) {
      const path = q.shift(); if (seen.has(path)) continue; seen.add(path);
      let status; try { const r = await p.goto(B + path, { waitUntil: 'domcontentloaded', timeout: 30000 }); status = r.status(); } catch (e) { status = 'ERR'; }
      const body = await p.locator('body').innerText().catch(() => '');
      if (status !== 200 || /could not be found|Application error|Internal Server Error|خطأ غير متوقع/.test(body)) { bad.push({ u, path, status, from: p.url() }); continue; }
      if (p.url().includes('/login')) { bad.push({ u, path, status: 'redirected-to-login' }); continue; }
      const links = await p.$$eval('a[href]', as => as.map(a => a.getAttribute('href')));
      for (const h of links) { const n = norm(h); if (n && !seen.has(n) && !/\.(pdf|csv|xlsx|json|png)$/.test(n) && !n.startsWith('/api/attachments') && !n.startsWith('/reports/export') && !/\/(export|download)/.test(n)) q.push(n); }
    }
    total += seen.size; console.log(u, 'pages', seen.size); await ctx.close();
  }
  console.log('TOTAL', total, 'BAD', bad.length); require('fs').writeFileSync(__dirname + '/crawl-bad.json', JSON.stringify(bad, null, 1)); for (const x of bad) console.log(x.u, x.status, x.path); await b.close();
})();
