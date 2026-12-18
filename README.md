# Lupa

Project-finance CRM: contracts, collection invoices (cuentas de cobro), payments, costs, receivables and documents per project. Spanish and English.

## Structure

- `packages/core`: shared money rules and roles
- `apps/api`: NestJS API (Drizzle, PostgreSQL)
- `apps/web`: Next.js web app

## Run locally

```bash
npm install
npm run db:up                      # PostgreSQL on port 5433 (Docker), or: npm run db
cp apps/api/.env.example apps/api/.env   # then fill in TOTP_ENCRYPTION_KEY
cd apps/api && npx drizzle-kit migrate && npx tsx --env-file=.env src/db/seed.ts
npm run dev                        # API on :4000, web on :3000
```

## Tests

```bash
npm test -w @lupa/core                                   # money, rules, roles and company scope
cd apps/api && npx vitest run --config ./vitest.config.e2e.ts   # API end to end, on throwaway lupa_test_* databases
```
