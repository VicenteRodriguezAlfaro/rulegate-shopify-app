# Shopify App Store Listing (ASO Optimized)

## App Name
**RuleGate: Checkout & ZIP Rules**

## Tagline (max 62 chars)
Block PO Boxes, restrict ZIP/States & enforce B2B MOQ natively

## Primary Category
Orders and shipping > Checkout rules / Validation

## Target High-Intent Keywords
- block PO box checkout
- restrict shipping by zip code
- checkout validation rules
- shopify functions checkout
- minimum order quantity B2B
- case pack multiples wholesale

## Short Description
Stop unshippable orders and enforce compliance before payment is captured. RuleGate runs natively on Shopify Functions (<5ms, zero theme code) to block PO Boxes, restrict regulated or oversized products by ZIP code/state/country, and enforce B2B minimum order subtotals or case-pack multiples — even on Shop Pay and Apple Pay.

## Key Benefits (Bullets)
1. **Block PO Boxes & APO/FPO:** Eliminate costly FedEx/UPS/DHL reroute fees automatically.
2. **Granular Geo Restrictions:** Block or allow specific SKUs/tags by country, state, exact ZIP, prefix (`995*`), or range with bulk CSV import.
3. **B2B MOQ & Case-Pack Multiples:** Enforce wholesale minimums ($250+) and case-pack increments without affecting retail shoppers.
4. **Built-in Checkout Simulator:** Test any cart & address against your rules before going live.
5. **Native Shopify Functions:** Works on all Shopify plans (no Plus required), zero storefront scripts, 100% theme-safe.

## Pricing Tiers (Shopify Billing API — Priced Below Market Leaders)
- **Free:** 1 active rule (great for testing & dev stores)
- **Starter ($4.99/month, 7-day free trial):** Up to 5 active rules + 1-click templates
- **Pro ($11.99/month, 7-day free trial):** Unlimited rules + CSV ZIP import + B2B MOQ & case packs
- **Plus & Enterprise ($24.99/month, 7-day free trial):** Unlimited rules + priority SLA support

## Deployment Checklist (Shopify Partners)
1. Create a free Shopify Partner account at https://partners.shopify.com
2. Install Shopify CLI globally: `npm install -g @shopify/cli`
3. Link app: `shopify app config link` (updates `shopify.app.toml` with your `client_id`)
4. Deploy the backend (Fly.io, Render, or Railway) with `DATABASE_URL` (PostgreSQL) and `SHOPIFY_API_KEY` / `SHOPIFY_API_SECRET`
5. Deploy the Cart Validation Function extension: `shopify app deploy`
6. Host `site/index.html` and `site/privacy.html` (Cloudflare Pages / Vercel — free) and paste the URLs into your Partner listing
7. Submit for Shopify App Store review
