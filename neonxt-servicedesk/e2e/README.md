# End-to-end tests

Browser tests (Playwright) that drive the real UI as the demo users.

```bash
# against a local server (npm run build && npx next start -p 3100, with a fresh ./data)
node e2e/workflows.js
node e2e/crawl.js

# against the live demo
BASE=https://neonxt-servicedesk.netlify.app node e2e/workflows.js
```

`workflows.js` runs 12 business workflows (54 steps): incident lifecycle, VPN request with multi-stage approvals and
execution tasks, approver rejection, hardware, license (allocation + vendor verification), purchase, problem, change
(CAB), knowledge article review/publish, asset registration + digital custody handover with OTP, HR hire event via the
integration API, notifications and report export. `crawl.js` follows every link for six roles and reports any page that
fails or shows a 404.

The license workflow allocates an Adobe Acrobat seat to the employee, so a second run on the same data fails by
design ("already holds this plan"); start from fresh data or reset it from /admin/data.
