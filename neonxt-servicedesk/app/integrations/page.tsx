import { syncDb } from "@/lib/remote";
import Link from "next/link";
import { requireUser, i18n, run, str, flash } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { userName, users } from "@/lib/directory";
import { fmtDate } from "@/lib/i18n";
import * as I from "@/lib/modules/integrations";
import { PageHeader, Card, Badge, Tabs, Notice, Req, Empty, Field, KV } from "@/components/ui";

const TONE: Record<string, string> = {
  processed: "approved", sent: "approved", ticket_created: "approved", reply_added: "approved", approved: "approved",
  failed: "rejected", rejected: "rejected", review: "pending", queued: "pending", duplicate: "Low", ignored_duplicate: "Low", ignored_autoreply: "Low", discarded: "Low", received: "Open",
};

export default async function Integrations({ searchParams }: { searchParams: { tab?: string; status?: string; channel?: string } }) {
  await syncDb();
  const user = requireUser("integration.manage");
  const { t, lang, calendar } = i18n();
  const tab = searchParams.tab ?? "email";
  const back = `/integrations?tab=${tab}`;
  const s = getSettings();
  const d = (iso?: string) => fmtDate(iso, lang, calendar);

  async function simulate(fd: FormData) {
    "use server";
    await run("/integrations?tab=email", async () => {
      const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
      const attachments = await Promise.all(files.map(async (f) => ({ name: f.name, contentBase64: Buffer.from(await f.arrayBuffer()).toString("base64") })));
      const headers: Record<string, string> = {};
      if (str(fd, "autoSubmitted")) headers["Auto-Submitted"] = "auto-replied";
      if (str(fd, "inReplyTo")) headers["In-Reply-To"] = str(fd, "inReplyTo");
      const r = I.processInboundEmail({ messageId: str(fd, "messageId") || `<sim-${Date.now()}@mail.local>`, from: str(fd, "from"), subject: str(fd, "subject"), body: str(fd, "body"), headers, attachments });
      flash(r.status === "review" ? "err" : "ok", `${r.status}${r.ticketId ? ` → ${r.ticketId}` : ""}${r.reason ? ` (${r.reason})` : ""}`);
    });
  }
  async function decide(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/integrations?tab=email", (u) => I.decideReviewEmail(u, str(fd, "id"), str(fd, "decision") as any, str(fd, "beneficiaryId") || undefined), t("تم", "Done"));
  }
  async function newClient(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/integrations?tab=clients", (u) => {
      const { client, apiKey } = I.createClient(u, { name: str(fd, "name"), scopes: fd.getAll("scopes").map(String) });
      flash("ok", `${client.name}: ${t("مفتاح API (يُعرض مرة واحدة فقط)", "API key (shown once only)")}: ${apiKey}`);
    });
  }
  async function rotate(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/integrations?tab=clients", (u) => {
      const key = I.rotateKey(u, str(fd, "id"));
      flash("ok", `${t("المفتاح الجديد (يُعرض مرة واحدة فقط)", "New key (shown once only)")}: ${key}`);
    });
  }
  async function toggle(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/integrations?tab=clients", (u) => I.setClientEnabled(u, str(fd, "id"), str(fd, "enabled") === "1"), t("تم الحفظ", "Saved"));
  }
  async function retryLog(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/integrations?tab=logs", (u) => I.retryEventManually(u, str(fd, "id")), t("تمت إعادة المحاولة", "Retried"));
  }
  async function retryNtf(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/integrations?tab=outbox", (u) => I.retryNotification(u, str(fd, "id")), t("تمت إعادة المحاولة", "Retried"));
  }
  async function savePolicy(fd: FormData) {
    "use server";
    const { t } = i18n();
    await run("/integrations?tab=policy", (u) => {
      const events: Record<string, { email: boolean; teams: boolean }> = {};
      for (const e of I.KNOWN_EVENTS) events[e] = { email: fd.get(`${e}:email`) === "on", teams: fd.get(`${e}:teams`) === "on" };
      I.savePolicy(u, events, { email: fd.get("default:email") === "on", teams: fd.get("default:teams") === "on" });
    }, t("تم حفظ السياسة", "Policy saved"));
  }

  const tabs = [
    { key: "email", label: t("البريد الوارد", "Inbound email"), href: "/integrations?tab=email", count: I.inboundEmails().filter((m) => m.status === "review").length },
    { key: "outbox", label: t("صندوق الإرسال", "Outbox"), href: "/integrations?tab=outbox" },
    { key: "policy", label: t("سياسة القنوات", "Channel policy"), href: "/integrations?tab=policy" },
    { key: "clients", label: t("التكاملات المعتمدة", "Approved integrations"), href: "/integrations?tab=clients" },
    { key: "logs", label: t("سجل التكامل", "Integration log"), href: "/integrations?tab=logs", count: I.integrationLogs().filter((l) => l.status === "failed").length },
    { key: "sso", label: t("الهوية والدخول", "Identity / SSO"), href: "/integrations?tab=sso" },
  ];

  return (
    <div>
      <PageHeader code="14" title={t("التكاملات", "Integrations")} subtitle={t("البريد الوارد، الإشعارات، والتكاملات المعتمدة مع سجل الأخطاء وإعادة المحاولة", "Inbound mail, notifications and approved integrations with failure log & retries")} />
      <Tabs tabs={tabs} active={tab} />

      {tab === "email" && (
        <div className="space-y-4">
          <Card title={<>{t("محاكاة بريد وارد", "Simulate inbound email")}<Req ids="BR-14-01" /></>}>
            <Notice>
              {t("الصندوق المعتمد", "Approved mailbox")}: <b>{s.supportMailbox}</b> · {t("النطاقات المسموحة", "Allowed domains")}: <b>{s.allowedEmailDomains.join(", ")}</b> ·{" "}
              {t("للرد على تذكرة ضع الرمز في الموضوع مثل", "To reply to a ticket put the token in the subject, e.g.")} <code>[INC-00012]</code>. API: <code>POST /api/email/inbound</code> (x-api-key, scope email.inbound).
            </Notice>
            <form action={simulate} className="grid gap-3 sm:grid-cols-2">
              <Field label={t("من", "From")}><input name="from" className="input" required defaultValue="emp1@bcare.example" /></Field>
              <Field label="Message-ID"><input name="messageId" className="input" placeholder={t("فارغ = توليد تلقائي", "empty = auto-generate")} /></Field>
              <Field label={t("الموضوع", "Subject")}><input name="subject" className="input" required /></Field>
              <Field label="In-Reply-To"><input name="inReplyTo" className="input" /></Field>
              <div className="sm:col-span-2"><Field label={t("النص", "Body")}><textarea name="body" className="input" rows={3} /></Field></div>
              <Field label={t("مرفقات", "Attachments")}><input type="file" name="files" multiple className="input" /></Field>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="autoSubmitted" value="1" /> {t("رد تلقائي (Auto-Submitted)", "Auto-reply (Auto-Submitted header)")}</label>
              <div><button className="btn-primary">{t("استلام", "Receive")}</button></div>
            </form>
          </Card>
          <Card title={t("قائمة المراجعة (مرسل غير مخول)", "Review queue (unauthorized sender)")}>
            {I.inboundEmails().filter((m) => m.status === "review").length === 0 ? <Empty>{t("لا توجد رسائل", "No messages")}</Empty> : (
              <table className="table">
                <thead><tr><th>{t("من", "From")}</th><th>{t("الموضوع", "Subject")}</th><th>{t("السبب", "Reason")}</th><th>{t("القرار", "Decision")}</th></tr></thead>
                <tbody>
                  {I.inboundEmails().filter((m) => m.status === "review").map((m) => (
                    <tr key={m.id}>
                      <td>{m.from}<div className="text-xs text-slate-400">{d(m.receivedAt)}</div></td>
                      <td>{m.subject}<div className="text-xs text-slate-500">{m.body.slice(0, 160)}</div></td>
                      <td className="text-xs">{m.reason}</td>
                      <td>
                        <form action={decide} className="flex flex-wrap gap-1">
                          <input type="hidden" name="id" value={m.id} />
                          <select name="beneficiaryId" className="input w-44">
                            <option value="">{t("المستفيد: أنا", "Beneficiary: me")}</option>
                            {users().filter((x) => x.status === "active").map((x) => <option key={x.id} value={x.id}>{lang === "ar" ? x.nameAr : x.nameEn}</option>)}
                          </select>
                          <button name="decision" value="approve" className="btn-primary btn-sm">{t("إنشاء تذكرة", "Create ticket")}</button>
                          <button name="decision" value="discard" className="btn-danger btn-sm">{t("تجاهل", "Discard")}</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <Card title={t("سجل البريد الوارد", "Inbound mail log")}>
            <table className="table">
              <thead><tr><th>{t("الوقت", "Time")}</th><th>Message-ID</th><th>{t("من", "From")}</th><th>{t("الموضوع", "Subject")}</th><th>{t("النتيجة", "Result")}</th><th>{t("التذكرة", "Ticket")}</th><th>{t("المرفقات", "Attachments")}</th></tr></thead>
              <tbody>
                {I.inboundEmails().slice().reverse().slice(0, 100).map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap text-xs">{d(m.receivedAt)}</td>
                    <td className="font-mono text-xs">{m.messageId}</td>
                    <td className="text-xs">{m.from}</td>
                    <td>{m.subject}</td>
                    <td><Badge tone={TONE[m.status]}>{m.status}</Badge>{m.reason && <div className="text-xs text-slate-400">{m.reason}</div>}</td>
                    <td>{m.ticketId ? <Link className="link" href={`/tickets/${m.ticketId}`}>{m.ticketId}</Link> : "—"}</td>
                    <td className="text-xs">{(m.attachmentResults ?? []).map((a) => `${a.name}: ${a.status}`).join(" · ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === "outbox" && (
        <Card title={<>{t("صندوق إرسال البريد و Teams", "Email & Teams outbox")}<Req ids="BR-14-02" /></>}>
          <Notice>{t("نصوص الإشعارات تُبنى من البيانات العامة فقط ولا تتضمن الملاحظات الداخلية. الفاشلة يُعاد إرسالها تلقائيًا حتى", "Notification bodies are built from public data only and never contain internal notes. Failed ones are retried automatically up to")} {s.integrationMaxRetries} {t("مرات.", "attempts.")}</Notice>
          <form className="mb-3 flex gap-2">
            <input type="hidden" name="tab" value="outbox" />
            <select name="status" defaultValue={searchParams.status ?? ""} className="input w-40"><option value="">{t("كل الحالات", "All statuses")}</option>{["queued", "sent", "failed"].map((x) => <option key={x}>{x}</option>)}</select>
            <select name="channel" defaultValue={searchParams.channel ?? ""} className="input w-40"><option value="">{t("كل القنوات", "All channels")}</option><option>email</option><option>teams</option></select>
            <button className="btn-secondary">{t("تصفية", "Filter")}</button>
          </form>
          <table className="table">
            <thead><tr><th>{t("الوقت", "Time")}</th><th>{t("القناة", "Channel")}</th><th>{t("الحدث", "Event")}</th><th>{t("المستلم", "Recipient")}</th><th>{t("الموضوع", "Subject")}</th><th>{t("الحالة", "Status")}</th><th>{t("المحاولات", "Attempts")}</th><th>{t("آخر خطأ", "Last error")}</th><th /></tr></thead>
            <tbody>
              {I.outbox(user, { status: searchParams.status, channel: searchParams.channel }).slice(0, 200).map((n) => (
                <tr key={n.id}>
                  <td className="whitespace-nowrap text-xs">{d(n.createdAt)}</td>
                  <td>{n.channel}</td>
                  <td className="font-mono text-xs">{n.event}</td>
                  <td>{userName(n.toUserId, lang)}</td>
                  <td className="text-xs">{n.subject}</td>
                  <td><Badge tone={TONE[n.status]}>{n.status}</Badge>{!I.channelAllowed(n.event, n.channel) && <div className="text-[10px] text-amber-600">{t("خارج السياسة", "outside policy")}</div>}</td>
                  <td>{n.attempts}</td>
                  <td className="text-xs text-red-600">{n.lastError ?? ""}</td>
                  <td>{n.status === "failed" && <form action={retryNtf}><input type="hidden" name="id" value={n.id} /><button className="btn-secondary btn-sm">{t("إعادة", "Retry")}</button></form>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === "policy" && (
        <Card title={<>{t("مصفوفة القنوات حسب الحدث", "Per-event channel matrix")}<Req ids="BR-14-02" /></>}>
          <Notice>{t("الإشعار داخل النظام مفعّل دائمًا. يحدد هذا الجدول إرسال البريد و Teams لكل حدث؛ يُفحص عبر المزود notify.channelAllowed.", "In-app notifications are always on. This matrix decides email / Teams per event; enforced through the notify.channelAllowed provider.")}</Notice>
          <form action={savePolicy}>
            <table className="table">
              <thead><tr><th>{t("الحدث", "Event")}</th><th>Email</th><th>Teams</th></tr></thead>
              <tbody>
                <tr className="font-semibold"><td>{t("الافتراضي (أحداث أخرى)", "Default (other events)")}</td><td><input type="checkbox" name="default:email" defaultChecked={I.getPolicy().defaults.email} /></td><td><input type="checkbox" name="default:teams" defaultChecked={I.getPolicy().defaults.teams} /></td></tr>
                {I.KNOWN_EVENTS.map((e) => (
                  <tr key={e}><td className="font-mono text-xs">{e}</td><td><input type="checkbox" name={`${e}:email`} defaultChecked={I.channelAllowed(e, "email")} /></td><td><input type="checkbox" name={`${e}:teams`} defaultChecked={I.channelAllowed(e, "teams")} /></td></tr>
                ))}
              </tbody>
            </table>
            <button className="btn-primary mt-3">{t("حفظ", "Save")}</button>
          </form>
        </Card>
      )}

      {tab === "clients" && (
        <div className="space-y-4">
          <Card title={<>{t("التكاملات المعتمدة", "Approved integration clients")}<Req ids="BR-14-03" /></>}>
            <table className="table">
              <thead><tr><th>{t("الاسم", "Name")}</th><th>{t("النطاقات", "Scopes")}</th><th>{t("المفتاح", "Key")}</th><th>{t("آخر استخدام", "Last used")}</th><th>{t("الحالة", "Status")}</th><th /></tr></thead>
              <tbody>
                {I.clients().map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}<div className="font-mono text-xs text-slate-400">{c.id}</div></td>
                    <td className="text-xs">{c.scopes.join(", ")}</td>
                    <td className="font-mono text-xs">••••{c.keyHint} <span className="text-slate-400">(sha256)</span></td>
                    <td className="text-xs">{d(c.lastUsedAt)}</td>
                    <td><Badge tone={c.enabled ? "active" : "inactive"}>{c.enabled ? t("مفعل", "Enabled") : t("معطل", "Disabled")}</Badge></td>
                    <td className="flex gap-1">
                      <form action={toggle}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="enabled" value={c.enabled ? "0" : "1"} /><button className="btn-secondary btn-sm">{c.enabled ? t("تعطيل", "Disable") : t("تفعيل", "Enable")}</button></form>
                      <form action={rotate}><input type="hidden" name="id" value={c.id} /><button className="btn-secondary btn-sm">{t("تدوير المفتاح", "Rotate key")}</button></form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title={t("إضافة تكامل", "Add integration")}>
            <form action={newClient} className="flex flex-wrap items-end gap-3">
              <Field label={t("الاسم", "Name")}><input name="name" className="input w-64" required /></Field>
              <div className="flex flex-wrap gap-3 text-sm">{I.SCOPES.map((sc) => <label key={sc} className="flex items-center gap-1"><input type="checkbox" name="scopes" value={sc} /> {sc}</label>)}</div>
              <button className="btn-primary">{t("إنشاء وإظهار المفتاح مرة واحدة", "Create & show key once")}</button>
            </form>
          </Card>
          <Card title={t("نقاط الاستقبال", "Endpoints")}>
            <KV items={[
              ["POST /api/integrations/hr", "x-api-key · scope hr.events → hr.handleEvent"],
              ["POST /api/integrations/monitoring", "x-api-key · scope monitoring.events → cmdb.ingestEvent"],
              ["POST /api/integrations/license-sync", "x-api-key · scope licenses.sync → licenses.importProviderData"],
              ["POST /api/email/inbound", "x-api-key · scope email.inbound"],
              [t("الجسم", "Body"), "JSON {eventId, ...} — eventId unique per client (idempotency)"],
            ]} />
          </Card>
        </div>
      )}

      {tab === "logs" && (
        <Card title={<>{t("سجل التكامل", "Integration log")}<Req ids="BR-14-03" /></>}>
          <table className="table">
            <thead><tr><th>{t("الوقت", "Time")}</th><th>{t("العميل", "Client")}</th><th>{t("الهدف", "Target")}</th><th>eventId</th><th>{t("الحالة", "Status")}</th><th>{t("المحاولات", "Attempts")}</th><th>{t("الخطأ", "Error")}</th><th /></tr></thead>
            <tbody>
              {I.integrationLogs().slice().reverse().slice(0, 200).map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap text-xs">{d(l.updatedAt)}</td>
                  <td className="text-xs">{I.clients().find((c) => c.id === l.clientId)?.name ?? l.clientId ?? t("غير معروف", "unknown")}</td>
                  <td>{l.target}</td>
                  <td className="font-mono text-xs">{l.eventId ?? "—"}</td>
                  <td><Badge tone={TONE[l.status]}>{l.status}</Badge>{l.exhausted && <div className="text-[10px] text-red-600">{t("استُنفدت المحاولات", "retries exhausted")}</div>}</td>
                  <td>{l.attempts}/{s.integrationMaxRetries}</td>
                  <td className="text-xs text-red-600">{l.error ?? ""}</td>
                  <td>{l.status === "failed" && !l.exhausted && I.TARGETS[l.target] && <form action={retryLog}><input type="hidden" name="id" value={l.id} /><button className="btn-secondary btn-sm">{t("إعادة", "Retry")}</button></form>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === "sso" && (
        <Card title={<>{t("الهوية المؤسسية", "Corporate identity")}<Req ids="BR-14-03" /></>}>
          <Notice tone="warn">{t("في بيئة الإنتاج يتم الدخول عبر مزود الهوية المؤسسي (Azure AD / SAML 2.0 / OIDC) مع المصادقة متعددة العوامل، وتُستمد الأدوار من مجموعات الدليل. شاشة الدخول الحالية لاختيار مستخدم تجريبي مخصصة للعرض فقط.", "In production users sign in through the corporate IdP (Azure AD / SAML 2.0 / OIDC) with MFA, and roles map from directory groups. The current login is a demo user picker for the MVP only.")}</Notice>
          <KV items={[
            [t("مزود الهوية", "Identity provider"), "Azure AD (Entra ID) — SAML 2.0 / OIDC"],
            [t("مزامنة المستخدمين", "User sync"), t("عبر أحداث نظام الموارد البشرية (hr.events)", "Via HR system events (hr.events)")],
            [t("تخطيط الأدوار", "Role mapping"), t("مجموعات AD → أدوار النظام (قابلة للضبط في إدارة المستخدمين)", "AD groups → system roles (managed in Users & roles)")],
            [t("الدخول الحالي", "Current login"), <Link key="l" className="link" href="/login">{t("اختيار مستخدم تجريبي", "Demo user picker")}</Link>],
          ]} />
        </Card>
      )}
    </div>
  );
}
