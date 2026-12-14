import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import "@/lib/boot";
import { users, getDept } from "@/lib/directory";
import { i18n } from "@/lib/session";
import { audit } from "@/lib/audit";

/**
 * MVP sign-in: pick a demo identity. Production uses the corporate IdP (SSO / Azure AD – BR-14-03);
 * the rest of the system only relies on the resolved user id + roles.
 */
export default function Login() {
  const { t, lang } = i18n();
  async function signIn(fd: FormData) {
    "use server";
    const id = String(fd.get("userId"));
    cookies().set("sd_user", id, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 12 });
    audit(id, "auth.login", "user", id);
    redirect("/");
  }
  const list = users().filter((u) => u.status === "active");
  return (
    <div className="mx-auto max-w-4xl py-8">
      <div className="mb-6 text-center">
        <div className="text-3xl font-extrabold text-brand-700">Neonxt <span className="text-accent-500">ServiceDesk</span></div>
        <p className="mt-2 text-sm text-slate-500">{t("اختر هوية تجريبية للدخول (في الإنتاج: الدخول الموحد عبر هوية المؤسسة)", "Choose a demo identity (production: corporate single sign-on)")}</p>
        <a href={`/api/lang?to=${lang === "ar" ? "en" : "ar"}`} className="link mt-2 inline-block text-sm">{lang === "ar" ? "English" : "العربية"}</a>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((u) => (
          <form key={u.id} action={signIn} className="card p-4">
            <input type="hidden" name="userId" value={u.id} />
            <div className="font-bold text-brand-700">{lang === "ar" ? u.nameAr : u.nameEn}</div>
            <div className="text-xs text-slate-500">{u.jobTitle} · {lang === "ar" ? getDept(u.departmentId)?.nameAr : getDept(u.departmentId)?.nameEn}</div>
            <div className="mt-2 flex flex-wrap gap-1">{u.roles.map((r) => <span key={r} className="rounded bg-brand-50 px-1.5 py-0.5 text-[11px] text-brand-700">{r}</span>)}{u.approverGroups.map((g) => <span key={g} className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-700">{g}</span>)}</div>
            <button className="btn-primary btn-sm mt-3 w-full">{t("دخول", "Sign in")}</button>
          </form>
        ))}
      </div>
    </div>
  );
}
