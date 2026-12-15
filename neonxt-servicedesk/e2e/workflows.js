const H = require('./helpers');
const { as, go, act, step, wf } = H;
const APPROVERS = ['u-linemgr', 'u-itmgr', 'u-cyber', 'u-owner', 'u-fin', 'u-ceo', 'u-supmgr', 'u-infmgr', 'u-hr', 'u-admin'];
const ctx = {};
async function create(user, tpl, fills) {
  const p = await as(user); await go(p, '/portal/new/' + tpl);
  const form = p.locator('form').filter({ has: p.locator('button:text-is("إرسال الطلب")') });
  await H.fillForm(form, fills);
  await autoFill(p, form);
  await p.click('button:text-is("إرسال الطلب")');
  try { await p.waitForURL(/\/tickets\/[A-Z]+-\d+/, { timeout: 30000 }); } catch { throw new Error('not submitted: ' + (await p.locator('[role=status]').allInnerTexts()).join(' ')); }
  return p.url().split('/tickets/')[1];
}
/** Fill any still-invalid required field (conditional fields that appeared). */
async function autoFill(p, form) {
  for (let i = 0; i < 6; i++) {
    const bad = await form.evaluate(f => [...f.elements].filter(e => e.name && !e.name.startsWith('$') && e.type !== 'hidden' && !e.checkValidity()).map(e => ({ name: e.name, tag: e.tagName, type: e.type })));
    if (!bad.length) return;
    for (const x of bad) {
      const el = form.locator(`[name="${x.name}"]`).first();
      if (x.tag === 'SELECT') { const v = await el.evaluate(s => [...s.options].map(o => o.value).find(Boolean)); await el.selectOption(v); }
      else if (x.type === 'date') await el.fill(/end|expiry|to/i.test(x.name) ? '2027-01-30' : '2026-12-30');
      else if (x.type === 'datetime-local') await el.fill(/end/i.test(x.name) ? '2026-12-30T23:30' : '2026-12-30T22:00');
      else if (x.type === 'number') await el.fill('1');
      else if (x.type === 'checkbox') await el.check();
      else if (x.type === 'email') await el.fill('e2e@example.com');
      else if (/ip/i.test(x.name)) await el.fill('10.10.10.10');
      else await el.fill('E2E value');
    }
    await p.waitForTimeout(700);
  }
}
async function status(id, user = 'u-admin') { const p = await as(user); const b = await go(p, '/tickets/' + id); return b; }
async function expectStatus(id, label, user) { const b = await status(id, user); if (!b.includes(label)) throw new Error(`expected status "${label}" on ${id}`); return label; }
/** Approve every pending stage of ticket `id`, whoever the approver is. */
async function approveAll(id, max = 8) {
  const done = [];
  for (let round = 0; round < max; round++) {
    let acted = false;
    for (const u of APPROVERS) {
      const p = await as(u); await go(p, '/approvals');
      const card = p.locator('div.rounded-md.border').filter({ has: p.locator(`a:text-is("${id}")`) }).first();
      if (!(await card.count())) continue;
      await card.locator('[name=reason]').fill('OK – E2E');
      const resp = p.waitForResponse(r => r.request().method() === 'POST');
      await card.locator('button:text-is("موافقة")').click(); await resp; await p.waitForLoadState('networkidle');
      const fl = await p.locator('[role=status]').first().innerText().catch(() => '');
      if (await p.locator('[role=status] .text-red-800').count()) throw new Error(`approve by ${u}: ${fl}`);
      done.push(u); acted = true; break;
    }
    if (!acted) break;
  }
  if (!done.length) throw new Error('no approver had ' + id + ' pending');
  return 'approved by ' + done.join(' → ');
}
async function assignWork(id, mgr, who) { const p = await as(mgr); await go(p, '/tickets/' + id); await act(p, 'إسناد', { assigneeId: who }); return `${mgr} assigned to ${who}`; }
async function startAndResolve(id, who, resolution) {
  const p = await as(who); await go(p, '/tickets/' + id);
  await act(p, 'بدء المعالجة / استئناف'); await act(p, 'حل', { resolution }); return 'resolved';
}
async function confirmClose(id, user) { const p = await as(user); await go(p, '/tickets/' + id); await act(p, 'نعم، تأكيد الحل وإغلاق الطلب'); return 'closed by requester'; }
async function teamMgrFor(id) { const b = await status(id); return /البنية التحتية/.test(b) ? 'u-infmgr' : /الأمن السيبراني/.test(b) ? 'u-itmgr' : 'u-supmgr'; }
/** Work every execution task of a ticket in dependency order: start, tick checklist, complete with evidence. */
async function completeTasks(id, who) {
  const doneIds = [];
  for (let round = 0; round < 8; round++) {
    const p0 = await as(who); const b = await go(p0, '/tickets/' + id);
    const rows = [...b.matchAll(/(TSK-\d+)\s*·[^\n]*\n?[^\n]*?(Open|InProgress|Blocked|Done|Cancelled|مفتوحة|قيد التنفيذ|محجوبة|مكتملة)/g)].map(m => ({ id: m[1], st: m[2] }));
    const ids = [...new Set([...b.matchAll(/TSK-\d+/g)].map(m => m[0]))].filter(x => !doneIds.includes(x));
    if (!ids.length) break;
    let progressed = false;
    for (const tid of ids) {
      let p = null;
      for (const w of [who, 'u-sp1', 'u-sp3', 'u-cyber', 'u-sp4', 'u-supmgr', 'u-infmgr']) { const q = await as(w); await go(q, '/tasks/' + tid); if (await q.locator('button:text-is("بدء التنفيذ"), button:text-is("إكمال المهمة")').count()) { p = q; break; } }
      if (!p) continue;
      if (await p.locator('button:text-is("بدء التنفيذ")').count()) await act(p, 'بدء التنفيذ');
      if (!(await p.locator('button:text-is("إكمال المهمة")').count())) continue;
      // tick checklist items
      for (let i = 0; i < 12; i++) {
        const left = await p.locator('form:has(input[name=done][value="1"])').count(); if (!left) break;
        const r = p.waitForResponse(x => x.request().method() === 'POST'); await p.locator('form:has(input[name=done][value="1"]) button').first().click(); await r;
        await p.waitForFunction(n => document.querySelectorAll('form input[name=done][value="1"]').length < n, left, { timeout: 15000 }).catch(() => {});
      }
      await act(p, 'إكمال المهمة', { evidence: __dirname + '/evidence.png' });
      doneIds.push(tid); progressed = true;
    }
    if (!progressed) break;
  }
  if (!doneIds.length) throw new Error('no task could be completed');
  return 'tasks done: ' + doneIds.join(', ');
}
const memberOf = { 'u-supmgr': 'u-sp1', 'u-infmgr': 'u-sp3', 'u-itmgr': 'u-cyber' };

(async () => {
  wf('1. بلاغ عطل (حادث) — دورة كاملة');
  ctx.inc = await step('الموظف يرفع بلاغ عطل', () => create('u-emp1', 'support-incident', { subject: 'E2E laptop does not boot', f_category: 'Hardware', f_affectedService: 'Laptop', f_impact: 'Medium', f_urgency: 'High', f_description: 'Black screen after update' }));
  if (ctx.inc) {
    await step('يظهر في "طلباتي" للموظف', async () => { const p = await as('u-emp1'); const b = await go(p, '/my-requests'); if (!b.includes(ctx.inc)) throw new Error('not listed'); return ctx.inc; });
    await step('يظهر في قائمة غير المسندة للمدير', async () => { const p = await as('u-supmgr'); const b = await go(p, '/tickets?view=unassigned'); if (!b.includes(ctx.inc)) throw new Error('not in unassigned'); });
    await step('المدير يسند للأخصائي', () => assignWork(ctx.inc, 'u-supmgr', 'u-sp1'));
    await step('الأخصائي يبدأ المعالجة', async () => { const p = await as('u-sp1'); await go(p, '/tickets/' + ctx.inc); await act(p, 'بدء المعالجة / استئناف'); });
    await step('الحل ممنوع قبل تسجيل الاستعادة (قاعدة BRD)', async () => { const p = await as('u-sp1'); await go(p, '/tickets/' + ctx.inc); const f = await act(p, 'حل', { resolution: 'x' }, { expectError: true }); if (!/استعادة/.test(f)) throw new Error('guard missing: ' + f); return f; });
    await step('الأخصائي يسجل استعادة الخدمة', async () => { const p = await as('u-sp1'); await go(p, '/incidents/' + ctx.inc); await act(p, 'تسجيل الاستعادة', { note: 'Service restored' }); });
    await step('الأخصائي يحل التذكرة', async () => { const p = await as('u-sp1'); await go(p, '/tickets/' + ctx.inc); await act(p, 'حل', { resolution: 'Reimaged the laptop' }); return expectStatus(ctx.inc, 'تم الحل'); });
    await step('الموظف يؤكد الحل ويُغلق', () => confirmClose(ctx.inc, 'u-emp1'));
    await step('الحالة النهائية: مغلق', () => expectStatus(ctx.inc, 'مغلق'));
  }

  wf('2. طلب صلاحية VPN — موافقات متعددة ثم تنفيذ');
  ctx.vpn = await step('الموظف يطلب VPN', () => create('u-emp1', 'access-vpn-new', { subject: 'E2E VPN access', f_beneficiary: 'u-emp1', f_profile: 'Standard', f_environment: 'Production', f_start: '2026-12-20', f_expiry: '2027-03-20', f_justification: 'Remote work' }));
  if (ctx.vpn) {
    await step('لا يمكن التنفيذ قبل الموافقات', async () => { const p = await as('u-supmgr'); const b = await go(p, '/tickets/' + ctx.vpn); if (!/بانتظار الموافقة/.test(b)) throw new Error('not awaiting approval'); return 'بانتظار الموافقة'; });
    await step('اعتماد كل مراحل الموافقة', () => approveAll(ctx.vpn));
    await step('حالة الموافقة: معتمد', async () => { const b = await status(ctx.vpn); if (/بانتظار الموافقة/.test(b) || !/معتمد/.test(b)) throw new Error('not approved'); return 'approved'; });
    const mgr = await teamMgrFor(ctx.vpn);
    await step('إسناد للفريق المختص', () => assignWork(ctx.vpn, mgr, memberOf[mgr]));
    await step('تنفيذ مهام الطلب (مع الدليل الإلزامي والتبعيات)', () => completeTasks(ctx.vpn, memberOf[mgr]));
    await step('الحل بعد اكتمال المهام', async () => { const p = await as(memberOf[mgr]); await go(p, '/tickets/' + ctx.vpn); if (await p.locator('button:text-is("بدء المعالجة / استئناف")').count()) await act(p, 'بدء المعالجة / استئناف'); await act(p, 'حل', { resolution: 'VPN profile created' }); return expectStatus(ctx.vpn, 'تم الحل'); });
    await step('الموظف يؤكد ويُغلق', () => confirmClose(ctx.vpn, 'u-emp1'));
  }

  wf('3. رفض الطلب من المعتمد');
  ctx.rej = await step('الموظف يطلب سجل DNS', () => create('u-emp1', 'infra-dns', { subject: 'E2E DNS record', f_domain: 'bcare.com.sa', f_recordType: 'A', f_name: 'e2e', f_ttl: '3600' }));
  if (ctx.rej) await step('المعتمد يرفض بسبب → الطلب مرفوض والمستفيد يُبلَّغ', async () => {
    for (const u of APPROVERS) { const p = await as(u); await go(p, '/approvals');
      const card = p.locator('div.rounded-md.border').filter({ has: p.locator(`a:text-is("${ctx.rej}")`) }).first();
      if (!(await card.count())) continue;
      await card.locator('[name=reason]').fill('Not justified'); const r = p.waitForResponse(x => x.request().method() === 'POST'); await card.locator('button:text-is("رفض")').click(); await r; await p.waitForLoadState('networkidle');
      const b = await status(ctx.rej); if (!/مرفوض/.test(b)) throw new Error('not rejected'); return 'rejected by ' + u; }
    const b = await status(ctx.rej); if (/لا تتطلب موافقة/.test(b)) return 'template needs no approval (skipped)'; throw new Error('no approver found');
  });

  /** Generic: create request, approve all stages, assign, complete tasks, resolve, requester closes. */
  async function fullRequest(title, user, tpl, fills, afterTasks) {
    wf(title);
    const id = await step('رفع الطلب من البوابة', () => create(user, tpl, { subject: 'E2E ' + tpl, ...fills }));
    if (!id) return;
    const b = await status(id);
    if (/بانتظار الموافقة/.test(b)) await step('اعتماد كل مراحل الموافقة', () => approveAll(id));
    const mgr = await teamMgrFor(id);
    await step('إسناد للفريق المختص', () => assignWork(id, mgr, memberOf[mgr]));
    const hasTasks = /TSK-\d+/.test(await status(id));
    if (hasTasks) await step('تنفيذ مهام الطلب', () => completeTasks(id, memberOf[mgr]));
    if (afterTasks) await afterTasks(id);
    await step('الحل', async () => { const p = await as(memberOf[mgr]); const cur = await go(p, '/tickets/' + id); if (/تم الحل/.test(cur) && !(await p.locator('button:text-is("حل")').count())) return 'تم الحل تلقائيًا بعد التحقق'; if (await p.locator('button:text-is("بدء المعالجة / استئناف")').count()) await act(p, 'بدء المعالجة / استئناف'); await act(p, 'حل', { resolution: 'Done – E2E' }); return expectStatus(id, 'تم الحل'); });
    await step('مقدم الطلب يؤكد ويُغلق', () => confirmClose(id, user));
    return id;
  }
  async function licVerify(id) {
    await step('التحقق من التخصيص لدى المزود', async () => {
      const p = await as('u-admin'); const b = await go(p, '/tickets/' + id); const l = (b.match(/LRQ-\d+/) || [])[0]; if (!l) throw new Error('no license request linked');
      const lb = await go(p, '/licenses/requests/' + l);
      if (await p.locator('button:text-is("تنفيذ التخصيص")').count()) { await act(p, 'تنفيذ التخصيص', { method: 'manual', providerRef: 'ADOBE-ORDER-E2E' }); await go(p, '/licenses/requests/' + l); }
      if (!(await p.locator('button:text-is("تم التحقق")').count())) throw new Error('no verify action on ' + l);
      await act(p, 'تم التحقق', { source: 'Adobe Admin Console' }); const v = await go(p, '/licenses/requests/' + l); if (!/completed|مكتمل/.test(v)) throw new Error('license request not completed'); return l + ' verified';
    });
  }
  await fullRequest('4. طلب جهاز محمول (أجهزة)', 'u-emp1', 'hw-laptop', { f_deviceType: 'Standard laptop', f_reason: 'New joiner' });
  await fullRequest('5. طلب ترخيص برنامج جديد', 'u-emp1', 'lic-new', { f_vendorId: 'V-ADOBE', f_productId: 'LP-ACRO', f_planId: 'PL-ACRO-PRO', f_reason: 'Need Acrobat to sign PDFs' }, licVerify);
  await fullRequest('6. طلب شراء', 'u-emp1', 'procurement-purchase', { f_item: 'Docking station', f_quantity: '2', f_estimatedCost: '1500', f_reason: 'Team setup' });

  wf('7. إدارة المشكلات');
  await step('المدير ينشئ مشكلة مرتبطة بالحادث', async () => { const p = await as('u-supmgr'); await go(p, '/problems'); await act(p, 'إنشاء', { title: 'E2E recurring boot failures', description: 'Root cause analysis', priority: 'High' }); const b = await go(p, '/problems'); if (!b.includes('E2E recurring boot failures')) throw new Error('problem not listed'); return 'created'; });

  wf('8. طلب تغيير (CAB)');
  ctx.chg = await step('مدير البنية يرفع طلب تغيير عام', async () => { const p = await as('u-infmgr'); await go(p, '/changes/new/general'); const f = p.locator('form').filter({ has: p.locator('button:text-is("تقديم")') }); await H.fillForm(f, { subject: 'E2E change', f_environment: 'Production', f_changeType: 'Normal', f_impact: 'Medium' }); await autoFill(p, f); await Promise.all([p.waitForURL(/\/(changes|tickets)\/[A-Z]+-\d+/, { timeout: 30000 }), f.locator('button:text-is("تقديم")').click()]); return p.url().split('/').pop(); });
  if (ctx.chg) await step('اعتماد مراحل التغيير', async () => { const b = await status(ctx.chg); if (!/بانتظار الموافقة/.test(b)) return 'no approval stage pending'; return approveAll(ctx.chg); });

  wf('9. قاعدة المعرفة');
  ctx.kb = await step('إنشاء مقال كمسودة', async () => { const p = await as('u-supmgr'); await go(p, '/kb/new'); const f = p.locator('form').filter({ has: p.locator('button:text-is("حفظ كمسودة")') }); await H.fillForm(f, { title: 'E2E How to reset VPN', body: 'Step 1. Step 2.', audience: 'all' }); await Promise.all([p.waitForURL(/\/kb\/KB-/), f.locator('button').click()]); return p.url().split('/').pop(); });
  if (ctx.kb) {
    await step('إرسال للمراجعة', async () => { const p = await as('u-supmgr'); await go(p, '/kb/' + ctx.kb); await act(p, 'إرسال للمراجعة'); });
    await step('المراجع يعتمد ثم يُنشر', async () => { const log = []; for (let r = 0; r < 4; r++) { let did = false; for (const u of ['u-itmgr', 'u-admin', 'u-infmgr']) { const p = await as(u); const b = await go(p, '/kb/' + ctx.kb); if (/·\s*published/.test(b)) return log.join(' → ') + ' → published'; const btn = p.locator('form button').filter({ hasText: /^(نشر|اعتماد)$/ }).first(); if (!(await btn.count())) continue; const txt = (await btn.innerText()).trim(); await act(p, txt, txt === 'نشر' ? { audience: 'all' } : {}); log.push(`${u}: ${txt}`); did = true; break; } if (!did) break; } const p = await as('u-admin'); const b = await go(p, '/kb/' + ctx.kb); if (!/published|منشور/.test(b)) throw new Error('not published: ' + log.join(', ')); return log.join(' → '); });
    await step('الموظف يجد المقال في قاعدة المعرفة', async () => { const p = await as('u-emp1'); const b = await go(p, '/kb?q=' + encodeURIComponent('E2E How to reset VPN')); if (!b.includes('E2E How to reset VPN')) throw new Error('not visible to employee'); });
  }

  wf('10. الأصول والعهد (تسليم رقمي برمز تحقق)');
  await step('تسجيل أصل جديد', async () => { const p = await as('u-admin'); await go(p, '/assets/new'); const f = p.locator('form').filter({ has: p.locator('button:text-is("تسجيل")') }); const tag = 'E2E-' + Date.now().toString().slice(-6); await H.fillForm(f, { tag, serial: 'SN' + tag, c_cpu: 'i7' }); await autoFill(p, f); await Promise.all([p.waitForURL(/\/assets\/AST-/), f.locator('button:text-is("تسجيل")').click()]); return p.url().split('/').pop(); });
  ctx.cus = await step('إنشاء تسليم عهدة للموظف وحجز أصل', async () => { const a = await as('u-admin'); await go(a, '/custody/new'); const f = a.locator('form').filter({ has: a.locator('button:text-is("إنشاء التسليم وحجز الأصول")') }); await H.fillForm(f, { employeeId: 'u-emp1', method: 'digital' }); await f.locator('[name=asset]').first().check(); await Promise.all([a.waitForURL(/\/custody\/CUS-/), f.locator('button:text-is("إنشاء التسليم وحجز الأصول")').click()]); return a.url().split('/').pop(); });
  if (ctx.cus) {
    await step('إرسال الإشعار ورمز التحقق', async () => { const a = await as('u-admin'); await go(a, '/custody/' + ctx.cus); return act(a, 'إرسال الإشعار ورمز التحقق'); });
    await step('الموظف يقر بالاستلام بالرمز', async () => { const e = await as('u-emp1'); const b = await go(e, '/custody/' + ctx.cus); const code = (b.match(/\b\d{6}\b/) || [])[0]; if (!code) throw new Error('demo code not shown'); await act(e, 'أقر بالاستلام وأؤكد', { code }); const b2 = await go(e, '/custody/' + ctx.cus); if (!/مؤكد|تم التأكيد|Confirmed/.test(b2)) throw new Error('not confirmed'); return 'confirmed with code ' + code; });
  }

  wf('11. الموارد البشرية — تعيين موظف عبر التكامل');
  await step('حدث تعيين من نظام HR عبر API', async () => { const r = await fetch(H.B + '/api/integrations/hr', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'dev-hr-key' }, body: JSON.stringify({ eventId: 'E2E-' + Date.now(), type: 'hire', employeeNo: 'E9' + Date.now().toString().slice(-4), nameEn: 'E2E New Hire', nameAr: 'موظف تجريبي', departmentId: 'D-OPS', jobTitle: 'Analyst', managerId: 'u-linemgr', startDate: '2027-01-05' }) }); const j = await r.json(); if (r.status >= 300) throw new Error(r.status + ' ' + JSON.stringify(j)); ctx.hr = j; return r.status + ' ' + JSON.stringify(j).slice(0, 100); });
  await step('ملف التعيين يظهر في دورة حياة الموظف (مدير التقنية)', async () => { const p = await as('u-itmgr'); const b = await go(p, '/hr'); if (!/E2E New Hire|موظف تجريبي/.test(b)) throw new Error('case not listed'); });

  wf('12. الإشعارات والتقارير');
  await step('الموظف لديه إشعارات بتحديثات طلباته', async () => { const p = await as('u-emp1'); const b = await go(p, '/notifications'); const n = (b.match(/(INC|REQ)-\d+/g) || []).length; if (!n) throw new Error('no ticket notifications'); return n + ' notification refs'; });
  await step('تصدير تقرير CSV', async () => { const p = await as('u-admin'); const r = await p.request.get(H.B + '/reports/export?ds=tickets'); const t = await r.text(); if (r.status() !== 200 || t.split('\n').length < 3) throw new Error('export ' + r.status()); return r.status() + ', ' + t.split('\n').length + ' lines'; });
  await step('لوحة التقارير تعمل', async () => { const p = await as('u-itmgr'); await go(p, '/reports'); await go(p, '/reports/builder?ds=tickets'); });

  await H.done();
})();
