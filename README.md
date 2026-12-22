# Lupa

CRM and project-finance tool for a group of companies: sales (clients, opportunities, quotes, contracts), operations (projects, activities, support, licences) and money (collection invoices, payment orders, payments, receivables, costs, treasury), with alerts, reports and an audit log. Spanish and English.

The handover notes and test walkthroughs are kept with the private project documents, outside the repository.

## Structure

- `packages/core`: shared money rules and roles
- `apps/api`: NestJS API (Drizzle, PostgreSQL)
- `apps/web`: Next.js web app

## Run locally

```bash
npm install
npm run db:up                      # PostgreSQL on port 5433 (Docker), or: npm run db
cp apps/api/.env.example apps/api/.env   # then fill in TOTP_ENCRYPTION_KEY
cd apps/api && npx drizzle-kit migrate && npm run db:seed:all   # full demo (wipes business data)
# on a database that already has clients and projects: npm run db:seed:product (adds only, never wipes)
npm run dev                        # API on :4000, web on :3000
```

## Tests

```bash
npm test -w @lupa/core                                   # money, rules, roles and company scope
cd apps/api && npx vitest run --config ./vitest.config.e2e.ts   # API end to end, on throwaway lupa_test_* databases
cd apps/web && npm run lint && npm run check:i18n               # lint, and every translation key exists in es and en
```
