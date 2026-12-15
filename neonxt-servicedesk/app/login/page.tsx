import { syncDb } from "@/lib/remote";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import "@/lib/boot";
import { users, getDept } from "@/lib/directory";
import { i18n } from "@/lib/session";
import { audit } from "@/lib/audit";
import { Flash } from "@/components/Flash";
import { Icon } from "@/components/Icon";
import type { User } from "@/lib/types";
import { flushDb, syncDb as syncShared } from "@/lib/remote";

/**
 * MVP sign-in: pick a demo identity. Production uses the corporate IdP (SSO / Azure AD – BR-14-03);
 * the rest of the system only relies on the resolved user id + roles.
 */
const GROUPS: { key: string; ar: string; en: string; match: (u: User) => boolean }[] = [
  { key: "admin", ar: "إدارة النظام والمراجعة", en: "Administration & audit", match: (u) => u.roles.includes("admin") || u.roles.includes("auditor") },
  { key: "mgmt", ar: "المدراء والمعتمدون", en: "Managers & approvers", match: (u) => u.roles.includes("manager") || u.roles.includes("approver") },
  { key: "it", ar: "فريق الدعم الفني", en: "IT support team", match: (u) => u.roles.includes("specialist") },
  { key: "emp", ar: "الموظفون", en: "Employees", match: () => true },
];

const ROLE: Record<string, [string, string]> = {
  requester: ["موظف", "Employee"], specialist: ["أخصائي", "Specialist"], manager: ["مدير", "Manager"],
  approver: ["معتمد", "Approver"], admin: ["مسؤول", "Admin"], auditor: ["مراجع", "Auditor"],
};

export default async function Login() {
  await syncDb();
  const { t, lang } = i18n();
  async function signIn(fd: FormData) {
    "use server";
    await syncShared();
    const id = String(fd.get("userId"));
    cookies().set("sd_user", id, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 12 });
    audit(id, "auth.login", "user", id);
    await flushDb();
    redirect("/");
  }
  const list = users().filter((u) => u.status === "active");
  const seen = new Set<string>();
  const grouped = GROUPS.map((g) => {
    const members = list.filter((u) => !seen.has(u.id) && g.match(u));
    members.forEach((u) => seen.add(u.id));
    return { ...g, members };
  }).filter((g) => g.members.length);

  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {/* Brand panel */}
      <aside className="sticky top-0 hidden h-screen flex-col justify-between overflow-hidden bg-brand-700 p-10 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/bcare-logo-white.svg" alt="BCare" width={96} height={40} className="h-10 w-auto" />
          <span className="h-6 w-px bg-white/20" />
          <span className="text-[14px] font-semibold tracking-wide text-white">NEONXT <span className="font-normal text-accent-400">ITSM</span></span>
        </div>
        <div className="max-w-md">
          <span className="mb-5 block h-1 w-12 rounded-full bg-accent-500" />
          <h1 className="text-[28px] font-semibold leading-[1.4] tracking-tight text-white">{t("منصة واحدة لخدمات تقنية المعلومات والأصول والأعمال الداخلية", "One platform for IT services, assets and internal work")}</h1>
          <ul className="mt-8 space-y-4 text-[14px] text-brand-100">
            {[
              ["clock", t("اتفاقيات مستوى خدمة تُحتسب بساعات العمل الفعلية", "Service levels measured in real business hours")],
              ["approve", t("موافقات متعددة المراحل مع التفويض والتصعيد", "Multi-stage approvals with delegation and escalation")],
              ["shield", t("صلاحيات دقيقة وسجل تدقيق لكل إجراء", "Fine-grained access and an audit trail for every action")],
            ].map(([i, s]) => (
              <li key={s} className="flex items-start gap-3"><span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-accent-500/15 text-accent-400"><Icon name={i} size={15} /></span><span className="pt-0.5">{s}</span></li>
            ))}
          </ul>
        </div>
        <div className="text-[12px] text-brand-200">{t("إدارة تقنية المعلومات · بي كير", "BCare · Information Technology")}</div>
        <div className="pointer-events-none absolute -bottom-32 -end-32 h-96 w-96 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -bottom-16 -end-16 h-64 w-64 rounded-full border border-white/10" />
      </aside>

      {/* Identity picker */}
      <main className="flex flex-col bg-white">
        <div className="flex items-center justify-between px-6 py-5 md:px-10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/bcare-logo.svg" alt="BCare" width={62} height={26} className="h-[26px] w-auto lg:invisible" />
          <a href={`/api/lang?to=${lang === "ar" ? "en" : "ar"}`} className="btn-ghost h-8 px-2.5 text-[12.5px]"><Icon name="globe" size={16} />{lang === "ar" ? "English" : "العربية"}</a>
        </div>
        <div className="mx-auto w-full max-w-2xl flex-1 px-6 pb-12 md:px-10">
          <Flash raw={cookies().get("sd_flash")?.value} />
          <h2 className="text-[22px] font-semibold tracking-tight text-slate-900">{t("تسجيل الدخول", "Sign in")}</h2>
          <p className="mt-1 text-[13.5px] text-slate-500">{t("بيئة تجريبية: اختر أحد الحسابات للدخول بصلاحياته. في بيئة الإنتاج يتم الدخول عبر حساب الشركة الموحد.", "Demo environment: choose an account to sign in with its permissions. Production uses corporate single sign-on.")}</p>

          <div className="mt-8 space-y-7">
            {grouped.map((g) => (
              <section key={g.key}>
                <h3 className="mb-2 text-[12px] font-medium text-slate-500">{t(g.ar, g.en)}</h3>
                <div className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
                  {g.members.map((u) => {
                    const name = lang === "ar" ? u.nameAr : u.nameEn;
                    const dept = getDept(u.departmentId);
                    return (
                      <form key={u.id} action={signIn}>
                        <input type="hidden" name="userId" value={u.id} />
                        <button className="group flex w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-slate-50">
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-[12px] font-semibold text-slate-600 group-hover:bg-brand-50 group-hover:text-brand-800">{name.split(/\s+/).slice(0, 2).map((p) => p[0]).join("")}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13.5px] font-medium text-slate-900">{name}</span>
                            <span className="block truncate text-[12px] text-slate-500">{u.jobTitle} · {lang === "ar" ? dept?.nameAr : dept?.nameEn}</span>
                          </span>
                          <span className="hidden shrink-0 text-[12px] text-slate-400 sm:block">{u.roles.map((r) => t(...(ROLE[r] ?? [r, r]))).join(" · ")}</span>
                          <Icon name="chevron" size={16} className="shrink-0 text-slate-300 group-hover:text-slate-500 rtl:rotate-180" />
                        </button>
                      </form>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
