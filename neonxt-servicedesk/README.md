# NEONXT ITSM — MVP

This is a working MVP of the **Neonxt ServiceDesk BRD V2.1** (BCare IT). It covers all 16 BRD modules: 106 business requirements, 40 workflows, the 23 launch service templates (§17), the approval matrix (§18) and the acceptance tests (§19).

The interface is bilingual: Arabic (RTL, the default) and English. You can choose Gregorian or Hijri (Umm al-Qura) dates in the settings. Every action is checked against permissions (RBAC) and written to an immutable audit log.

## Running it

```bash
cd neonxt-servicedesk
npm install
npm run dev          # http://localhost:3100
npm test             # acceptance tests (vitest)
npm run typecheck
npm run reset-data   # delete data/db.json; demo data is re-seeded on the next start
```

- **Data**: everything is stored in `data/db.json`, with attachments in `data/uploads/`. No database is needed. Tests run in memory (`SD_DB_MEMORY=1`).
- **Sign-in**: the `/login` page has demo identity cards (employee, specialist, team manager, IT manager, cyber security, finance, executive, HR, auditor, admin). In production this is replaced by corporate SSO (Azure AD / ADFS) through the same `lib/session.ts` interface.
- **Scheduler**: `lib/scheduler.ts` runs the jobs every 60 seconds: SLA, approval deadlines, auto-close, recurring tasks, renewals, custody, integration retries and so on. Admins can also run them by hand from `/admin/jobs`.

## Architecture

| Layer | Location | Notes |
|---|---|---|
| Domain engine | `lib/modules/*.ts` | One file per module; all business rules are enforced server-side |
| Infrastructure | `lib/db.ts`, `lib/rbac.ts`, `lib/audit.ts`, `lib/notify.ts`, `lib/hooks.ts`, `lib/registry.ts` | Storage, permissions, audit log, notifications (in-app, email, Teams), events between modules |
| Seed data | `lib/seed/*.ts` | Users, teams, the 23 templates, approval rules, SLA, assets, licenses… |
| UI | `app/**` (Next.js App Router + Server Actions) | Every mutation goes through `run()`, which checks permissions and shows a success or error message |
| Tests | `tests/*.test.ts` | Mapped to the §19 acceptance tests and to the BR identifiers |

Modules talk to each other through events (`emit`/`on`), guards (`addGuard`) and providers (`provide`/`query`) instead of direct imports. This avoids circular dependencies and lets any module be replaced later.

## Module map

| # | Module | Main pages |
|---|---|---|
| 01 | Self-service portal | `/portal`, `/my-requests`, `/my-profile` |
| 02 | Dynamic forms | `/portal/new/[template]` + `/admin/catalog/[id]` (preview) |
| 03 | Service catalog & templates (versioned) | `/admin/catalog` |
| 04 | Approvals & delegation | `/approvals`, `/admin/approval-rules` |
| 05 | Priority, SLA & automation | `/admin/sla`, `/admin/automation` |
| 06 | Incidents & major incidents | `/incidents` |
| 07 | Problems & root cause | `/problems` |
| 08 | Knowledge base | `/kb` |
| 09 | Assets, inventory & custody | `/assets`, `/inventory`, `/custody` |
| 10 | Changes & configuration (CMDB) | `/changes`, `/cmdb` |
| 11 | Employee lifecycle (HR) | `/hr` |
| 12 | Internal IT tasks & work logs | `/tasks`, `/worklogs` |
| 13 | Vendors, contracts & licenses | `/vendors`, `/licenses` |
| 14 | Integrations (email, Teams, HR, monitoring…) | `/integrations` |
| 15 | Reports & dashboards | `/reports` |
| 16 | Administration, audit & release readiness | `/admin`, `/admin/audit`, `/admin/release` |

## Suggested demo scenarios

1. **Employee** (`u-emp1`): request a production VPN → line manager approval → IT manager → cyber security → fulfillment tasks.
2. **Specialist** (`u-sp1`): work queue → change status → internal note → resolve, then the requester confirms or reopens.
3. **IT manager**: monitor SLA at the 75% and 100% thresholds, escalate, override priority with a reason.
4. **Admin**: edit a template draft → validate → publish a new version (existing tickets keep their version).
5. **Auditor**: read only. Any attempted change is refused and recorded in the audit log.

## Development integration keys

The integration endpoints under `/api/integrations/**` and `/api/email/**` accept these seeded development keys (stored only as SHA-256 hashes): `dev-hr-key` (scope `hr.events`), `dev-monitoring-key` (`monitoring.events`), `dev-mail-key` (`email.inbound`), `dev-m365-key` (`licenses.sync`). Keys can be rotated from `/integrations`. In production these keys must be replaced and kept in a secrets vault.

## Outside the MVP scope (to be completed before production)

- Real SSO, PostgreSQL storage instead of JSON, and object storage for attachments.
- Real connections to Exchange/Graph, Teams, the HR system, monitoring tools and license providers. The MVP simulates them through the same interfaces.
- Load and penetration testing as required by the go-live gate (§16).

## Deploying to Vercel (demo)

1. In Vercel: **Add New → Project → Import** the `raddad-ai` GitHub repository.
2. Set **Root Directory** to `neonxt-servicedesk` (framework: Next.js, detected automatically).
3. Deploy the `claude/magical-mccarthy-n9tw6x` branch (or merge it first).

On Vercel the data store lives in `/tmp/neonxt-data` (override with `SD_DATA_DIR`). Serverless instances are ephemeral, so demo data is re-seeded on cold starts and may differ between instances — fine for a demo, not for production (use PostgreSQL there). Background jobs can be run on demand from `/admin/jobs`.

## Deploying to Netlify (free tier)

Live demo: https://neonxt-servicedesk.netlify.app

`netlify.toml` builds with `npm run build` and the official `@netlify/plugin-nextjs` runtime. Connect the repository in Netlify with **Base directory** `neonxt-servicedesk`, or deploy manually with the Netlify CLI from this folder. On Netlify the data store lives in `/tmp/neonxt-data` (ephemeral, re-seeded on cold starts) — demo only.

## End-to-end tests

See `e2e/README.md`: 12 workflows / 54 steps and a link crawl, runnable locally or against the live demo.
