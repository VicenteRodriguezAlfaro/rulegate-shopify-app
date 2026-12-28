# RuleGate — Shopify Checkout & Shipping Rules App

Native **Shopify Cart & Checkout Validation Function** app that blocks PO Boxes, restricts regulated/hazmat items by ZIP/State/Country, and enforces B2B MOQ & case-pack multiples at checkout (including Shop Pay & Apple Pay).

## Quick Start (Local Preview Mode)

```bash
npm install
npx prisma generate
npx prisma db push
npm run dev
```

- Admin Dashboard: `http://localhost:5173`
- Backend API: `http://localhost:3000/api/health`

## Run Tests & Production Build

```bash
npm test
npm run typecheck
npm run build
```

## Project Structure

- `shared/` — Pure TypeScript rule engine & templates shared between the Shopify WASM Function and the Admin Simulator.
- `extensions/rulegate-validation/` — Native Shopify `cart.validations.generate.run` Function extension.
- `server/` — Express API, Prisma DB, Shopify Billing API, GraphQL Metafield Sync, and GDPR Webhooks.
- `src/` — Embedded Admin UI (Rule Builder, 1-Click Templates, Live Checkout Simulator, Billing).
- `site/` — Marketing landing page, Privacy Policy, and ASO App Store listing guide.
