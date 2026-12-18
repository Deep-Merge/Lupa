# Lupa 4.0: handover notes

For whoever runs, supports or extends Lupa after launch. It covers what the app does, the rules behind its numbers, how to operate it, and how to release it safely.

## 1. What Lupa is

Lupa is a CRM and project-finance tool for a group of companies. It covers each project's full lifecycle: from the sales opportunity, through the contract, the work and the bills, to the money that comes in and goes out. Every screen is in Spanish and English.

| Group | Screens |
|---|---|
| General | Dashboard, Notifications |
| Sales | Clients, Opportunities, Quotes, Contracts |
| Operations | Projects (with deliverables, changes, hours, risks, documents and history), Activities, Support, Licences |
| Finance | Collection invoices (cuentas de cobro), Payment orders, Payments received, Receivables, Costs and resources, Treasury |
| Administration | Reports, Audit, Users and roles, Settings (companies, group, global alert rules) |

**Multi-company.** The group has five legal entities: Lupa Consultores, Nexo Tecnología, Orbe Analítica, Vector Investigación and Prisma Datos.
- Each record belongs to one company, and each company has its own tax ID, bill numbering and bank details.
- A user who is tied to a company only ever sees that company.
- Group-wide users can switch between "All companies" and a single company.

## 2. Roles

Generated from `packages/core`, which is the single source the API enforces. *edit* means view and change. *view* means read only. A dash means the area is hidden.

| Area | Director | Finance | Project lead | Collaborator | Sales | Auditor |
|---|---|---|---|---|---|---|
| dashboard | edit | view | view | view | view | view |
| notifications | edit | edit | edit | edit | edit | edit |
| clients | edit | edit | view | — | edit | view |
| opportunities | edit | view | — | — | edit | view |
| quotes | edit | view | — | — | edit | view |
| contracts | edit | edit | view | — | view | view |
| projects | edit | edit | edit | view | view | view |
| tasks | edit | view | edit | edit | — | view |
| support | edit | view | edit | view | — | view |
| licences | edit | edit | edit | — | — | view |
| billing | edit | edit | — | — | — | view |
| orders | edit | edit | edit | — | — | view |
| payments | edit | edit | — | — | — | view |
| receivables | edit | edit | — | — | — | view |
| costs | edit | edit | — | — | — | view |
| treasury | edit | edit | — | — | — | view |
| reports | edit | view | — | — | — | view |
| audit | edit | view | — | — | — | view |
| users | edit | — | — | — | — | view |
| settings | edit | — | — | — | — | — |
| documents | edit | edit | edit | edit | edit | view |
| sees money | yes | yes | yes | no | yes | yes |

The table has some further limits on top of it:
- **Project leads** see only the projects they lead or are members of.
- **Collaborators** see only their own projects and tasks, and never see an amount.
- **Payment orders** need two people: whoever requests an order cannot approve it, and only Director or Finance can approve and pay.

## 3. Rules behind the numbers

Every calculation lives in `packages/core`. The dashboard, the reports and each module all call the same functions, and tests check that their totals agree.

- **Cut-off date.** Every figure is "as of" the cut-off date chosen in the top bar. It defaults to today in Bogotá time.
- **Currency.** COP and USD are never added together. Each view shows one currency at a time.

The dashboard figures are defined as follows:

| Figure | Definition |
|---|---|
| Receivable (por cobrar) | The balance of issued collection invoices, split into overdue and current |
| To bill (por facturar) | Planned instalments that don't have a collection invoice yet |
| Received | Confirmed client payments, net of reversals |
| Paid | Paid expenses, team payments and expense orders |
| Net cash | Received − paid |
| Cash margin | Net cash ÷ received × 100 |
| Planned margin | (Contracted − cost budget) ÷ contracted × 100 |

**Corrections.** Confirmed payments and paid expenses are never edited; they are reversed, and a reversal needs a reason. Approved orders aren't edited either; they are cancelled and requested again.

**Alerts.** Alerts are computed live from the global alert rules (Settings → Global alert rules). Each rule's days value sets how far ahead the alert warns.
- An overdue item always alerts while its event has an active rule.
- Missing documents always alert; no rule controls them.
- Each person keeps their own read and unread state.

**Daily digest.** At 7:00 Bogotá time, each person who has alerts gets one email. The digest only runs when `SMTP_URL` is set. A Director can also send it by hand from Settings.

**Tickets.** If no target date is entered, it is calculated from the resolution SLA. A ticket still open after its target date counts as past SLA.

**Licences.** An active licence whose end date has passed is shown as expired.

## 4. Running it

`apps/api/.env` holds the settings, documented in `.env.example`:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `PORT` | API port (4000) |
| `WEB_URL` | The web app's origin; the API only accepts requests from it |
| `TOTP_ENCRYPTION_KEY` | Key that encrypts two-step verification secrets. Never change it after launch, or existing MFA set-ups stop working |
| `UPLOAD_DIR` | Where uploaded documents are stored. Back it up together with the database |
| `SMTP_URL`, `SMTP_FROM` | Optional. They turn on the daily alert digest |

**Security already in place.**
- Session cookies and an origin check.
- Rate limits: 300 requests a minute per client, and 8 sign-in attempts a minute.
- Optional two-step verification (TOTP).
- A company-scope check on every route.
- Upload checks: the allowed types, the file's actual bytes, and size limits (25 MB, or 15 MB for invoice supports).
- CSV exports are protected against formula injection.
- An audit log of every change, sign-in, password change and reset, and MFA change.

**Performance.** Measured locally, every API call answers in under 20 ms; the target on the VPS is under 300 ms. Indexes cover the company, status and date filters. Lists are loaded whole and paged in the browser, which is fine up to a few hundred rows; the audit log already pages from the server. If one list grows past about 200 rows a screen, add server paging to that list.

## 5. Releasing a new version

1. **Back up.** Run `pg_dump` on the production database and copy `UPLOAD_DIR`. `lupa-deploy` on the VPS must do this first, every time.
2. **Migrate.** Run `npx drizzle-kit migrate` in `apps/api`. Migrations only add things; they are applied in order from `apps/api/drizzle`.
3. **Build.** Run `npm run build`. The web app is built with `next build --webpack`.
4. **Restart** the API and the web app, then check `GET /health` on the API and load the site.
5. **Smoke test.** Sign in as the Director, open the dashboard, then open one project and one collection invoice.

If a release goes wrong, restore the dump and the upload folder, then redeploy the previous commit.

## 6. Checks before every release

```bash
npm test -w @lupa/core                                          # every money, status and role rule
cd apps/api && npx vitest run && npx vitest run --config ./vitest.config.e2e.ts   # unit + end to end (throwaway lupa_test_* databases)
cd apps/web && npx tsc --noEmit && npm run lint && npm run check:i18n && node ../../node_modules/next/dist/bin/next build --webpack
```

The end-to-end suite includes a permission matrix:
- every route except sign-in needs a session;
- each of the six roles reads and writes exactly its areas;
- a company-B user is refused every company-A record.

## 7. Demo data

`npm run db:seed:all` in `apps/api` **wipes the business data**, then loads the full demo:
- Androw's five projects (PGN, Radar Político, Inmigración, Live Insight, México) under Lupa Consultores;
- one demo client and project in each of the other four companies;
- data for every module: sales, operations, spend and service.

Never run it against production. The sign-in details for the test users are in `apps/api/.env` (`SEED_ADMIN_*`) and are never committed.
