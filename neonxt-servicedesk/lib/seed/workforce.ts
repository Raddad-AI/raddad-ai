import type { DbHelpers } from "../db";
// Owned by the workforce module (HR lifecycle + IT tasks). Seed files receive helpers and must not import lib/db.
const NOW = () => new Date().toISOString();

export function seedWorkforce(h: DbHelpers) {
  // HR integration account: requester of lifecycle requests created from HR events (no operational role).
  if (!h.find("users", "u-hrsys")) {
    h.col("users").push({
      id: "u-hrsys", username: "hr.integration", nameAr: "تكامل الموارد البشرية", nameEn: "HR Integration", email: "hr.integration@bcare.example",
      employeeNo: "SYS-HR", roles: ["requester"], departmentId: "D-HR", branchId: "BR-RUH", teamIds: [], jobTitle: "Integration account",
      costCenter: "CC-310", approverGroups: [], status: "active",
    });
  }

  // Job/department → provisioning profile mapping (BR-11-01/02). First match by `order` wins; empty match fields = wildcard.
  const P = (id: string, order: number, departmentId: string, jobPattern: string, profile: string, licenseBundle: string[], deviceType: string) =>
    h.col("provisioningProfiles").push({ id, order, departmentId, jobPattern, profile, licenseBundle, deviceType, active: true, updatedAt: NOW() });
  P("PP-IT-DEV", 10, "D-IT", "developer|engineer", "Developer", ["M365 E3", "Visual Studio", "GitHub"], "laptop-dev");
  P("PP-FIN", 20, "D-FIN", "", "Finance", ["M365 E3", "ERP Finance"], "laptop");
  P("PP-EXEC", 30, "", "director|chief|cfo|ceo|vp", "Executive", ["M365 E5", "Power BI Pro"], "laptop-exec");
  P("PP-SALES", 40, "D-SALES", "", "Standard", ["M365 E3", "CRM"], "laptop");
  P("PP-CR", 50, "D-CR", "", "Standard", ["M365 E3", "CRM"], "desktop");
  P("PP-DEFAULT", 999, "", "", "Standard", ["M365 E3"], "laptop");

  // Recurring IT task templates (BR-12-01).
  h.col("recurringTemplates").push(
    {
      id: "RT-BACKUP", titleAr: "فحص النسخ الاحتياطي الأسبوعي", titleEn: "Weekly backup check", descriptionAr: "التحقق من نجاح مهام النسخ الاحتياطي واستعادة عينة",
      descriptionEn: "Verify backup jobs succeeded and test-restore a sample", frequency: "weekly", dayOfWeek: 0, dayOfMonth: 1, teamId: "TEAM-INF", assigneeId: "u-sp4",
      checklist: ["Review backup job report", "Test restore one sample file", "Record failures"], evidenceRequired: true, active: true,
      createdById: "u-infmgr", createdAt: NOW(),
    },
    {
      id: "RT-PATCH", titleAr: "مراجعة التحديثات الأمنية الشهرية", titleEn: "Monthly patch review", descriptionAr: "مراجعة تحديثات الأنظمة والخوادم المعلقة",
      descriptionEn: "Review pending OS/server patches and plan deployment", frequency: "monthly", dayOfWeek: 0, dayOfMonth: 5, teamId: "TEAM-INF", assigneeId: "u-sp3",
      checklist: ["Collect vendor bulletins", "Review WSUS/patch report", "Raise change for critical patches"], evidenceRequired: true, active: true,
      createdById: "u-infmgr", createdAt: NOW(),
    },
  );

  // A project grouping internal tasks.
  h.col("tasks").push({
    id: "PRJ-NET27", title: "Branch network refresh 2027", description: "تحديث شبكات الفروع 2027", kind: "project", teamId: "TEAM-INF", assigneeId: "u-infmgr",
    status: "InProgress", dependsOn: [], checklist: [], evidenceRequired: false, createdAt: NOW(), createdById: "u-itmgr",
    meta: { ownerId: "u-infmgr", startDate: "2026-12-01", endDate: "2027-03-31" },
  });
}
