import express from "express";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import { z } from "zod";
import { dbRuleToValidationRule, ensureShopExists, prisma } from "./db.js";
import { syncRulesToShopify } from "./shopifySync.js";
import { checkRuleCreationLimit, createBillingSubscription, getPlanDefinition } from "./billing.js";
import { handleAppUninstalledWebhook, handleComplianceWebhook } from "./webhooks.js";
import { simulateCheckoutRules } from "../shared/rule-engine.js";
import { RULE_TEMPLATES } from "../shared/templates.js";
import { PLANS, type CartValidationInput, type PlanKey } from "../shared/types.js";

const RuleInputSchema = z.object({
  name: z.string().min(2).max(120),
  type: z.enum(["PO_BOX", "GEO_RESTRICTION", "SUBTOTAL_LIMIT", "QUANTITY_LIMIT", "CASE_PACK"]),
  enabled: z.boolean().default(true),
  priority: z.number().int().min(1).max(999).default(10),
  config: z.record(z.unknown()),
  errorMsg: z.string().min(4).max(300),
  target: z.string().min(1).max(120).default("cart"),
});

function resolveShopDomain(req: express.Request): string {
  const fromHeader = req.header("X-Shop-Domain");
  const fromQuery = typeof req.query.shop === "string" ? req.query.shop : undefined;
  return fromHeader || fromQuery || process.env.DEMO_SHOP_DOMAIN || "demo-store.myshopify.com";
}

export function createApp() {
  const app = express();
  app.use(cors());
  app.use((req, res, next) => {
    const shop = typeof req.query.shop === "string" ? req.query.shop : "";
    const shopAncestor = /^[a-zA-Z0-9][a-zA-Z0-9-]*\.myshopify\.com$/.test(shop)
      ? `https://${shop}`
      : "https://*.myshopify.com";
    res.setHeader(
      "Content-Security-Policy",
      `frame-ancestors ${shopAncestor} https://admin.shopify.com;`
    );
    next();
  });

  // Webhooks MUST receive raw body before express.json() for HMAC verification
  app.post(
    "/api/webhooks/app-uninstalled",
    express.raw({ type: "application/json" }),
    handleAppUninstalledWebhook
  );
  app.post(
    "/api/webhooks/compliance",
    express.raw({ type: "application/json" }),
    handleComplianceWebhook
  );

  app.use(express.json({ limit: "1mb" }));

  // Healthcheck
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", app: "RuleGate", version: "1.0.0" });
  });

  // Get shop overview, rules, templates, and plan
  app.get("/api/dashboard", async (req, res) => {
    try {
      const shopDomain = resolveShopDomain(req);
      const shop = await ensureShopExists(shopDomain);
      const dbRules = await prisma.rule.findMany({
        where: { shopDomain },
        orderBy: [{ priority: "asc" }, { createdAt: "desc" }],
      });
      const rules = dbRules.map(dbRuleToValidationRule);
      const plan = getPlanDefinition(shop.plan);

      res.json({
        shop: {
          shopDomain: shop.shopDomain,
          plan: shop.plan,
          validationId: shop.validationId,
          blockOnFailure: shop.blockOnFailure,
          mode: shop.accessToken ? "shopify" : "demo",
        },
        plan,
        plans: Object.values(PLANS),
        rules,
        templates: RULE_TEMPLATES,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to load dashboard" });
    }
  });

  // Create rule
  app.post("/api/rules", async (req, res) => {
    try {
      const shopDomain = resolveShopDomain(req);
      await ensureShopExists(shopDomain);

      const parsed = RuleInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid rule payload", details: parsed.error.flatten() });
      }

      const limitCheck = await checkRuleCreationLimit(shopDomain, parsed.data.enabled);
      if (!limitCheck.allowed) {
        return res.status(402).json({ error: limitCheck.reason, upgradeRequired: true });
      }

      const created = await prisma.rule.create({
        data: {
          shopDomain,
          name: parsed.data.name,
          type: parsed.data.type,
          enabled: parsed.data.enabled,
          priority: parsed.data.priority,
          configJson: JSON.stringify(parsed.data.config),
          errorMsg: parsed.data.errorMsg,
          target: parsed.data.target,
        },
      });

      const allRules = (await prisma.rule.findMany({ where: { shopDomain } })).map(
        dbRuleToValidationRule
      );
      const sync = await syncRulesToShopify(shopDomain, allRules);

      return res.status(201).json({
        rule: dbRuleToValidationRule(created),
        sync,
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Failed to create rule" });
    }
  });

  // Install 1-click template
  app.post("/api/rules/from-template/:key", async (req, res) => {
    try {
      const shopDomain = resolveShopDomain(req);
      await ensureShopExists(shopDomain);

      const template = RULE_TEMPLATES.find((t) => t.key === req.params.key);
      if (!template) {
        return res.status(404).json({ error: "Template not found" });
      }

      const limitCheck = await checkRuleCreationLimit(shopDomain, true);
      if (!limitCheck.allowed) {
        return res.status(402).json({ error: limitCheck.reason, upgradeRequired: true });
      }

      const created = await prisma.rule.create({
        data: {
          shopDomain,
          name: template.name,
          type: template.type,
          enabled: true,
          priority: template.priority,
          configJson: JSON.stringify(template.config),
          errorMsg: template.errorMsg,
          target: template.target,
        },
      });

      const allRules = (await prisma.rule.findMany({ where: { shopDomain } })).map(
        dbRuleToValidationRule
      );
      const sync = await syncRulesToShopify(shopDomain, allRules);

      return res.status(201).json({ rule: dbRuleToValidationRule(created), sync });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Failed to install template" });
    }
  });

  // Update rule
  app.put("/api/rules/:id", async (req, res) => {
    try {
      const shopDomain = resolveShopDomain(req);
      const existing = await prisma.rule.findFirst({
        where: { id: req.params.id, shopDomain },
      });
      if (!existing) {
        return res.status(404).json({ error: "Rule not found" });
      }

      const parsed = RuleInputSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid update payload", details: parsed.error.flatten() });
      }

      // If transitioning from disabled -> enabled, check plan limit
      if (!existing.enabled && parsed.data.enabled === true) {
        const limitCheck = await checkRuleCreationLimit(shopDomain, true);
        if (!limitCheck.allowed) {
          return res.status(402).json({ error: limitCheck.reason, upgradeRequired: true });
        }
      }

      const updated = await prisma.rule.update({
        where: { id: existing.id },
        data: {
          name: parsed.data.name ?? existing.name,
          type: parsed.data.type ?? existing.type,
          enabled: parsed.data.enabled ?? existing.enabled,
          priority: parsed.data.priority ?? existing.priority,
          configJson: parsed.data.config ? JSON.stringify(parsed.data.config) : existing.configJson,
          errorMsg: parsed.data.errorMsg ?? existing.errorMsg,
          target: parsed.data.target ?? existing.target,
        },
      });

      const allRules = (await prisma.rule.findMany({ where: { shopDomain } })).map(
        dbRuleToValidationRule
      );
      const sync = await syncRulesToShopify(shopDomain, allRules);

      return res.json({ rule: dbRuleToValidationRule(updated), sync });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Failed to update rule" });
    }
  });

  // Delete rule
  app.delete("/api/rules/:id", async (req, res) => {
    try {
      const shopDomain = resolveShopDomain(req);
      const existing = await prisma.rule.findFirst({
        where: { id: req.params.id, shopDomain },
      });
      if (!existing) {
        return res.status(404).json({ error: "Rule not found" });
      }

      await prisma.rule.delete({ where: { id: existing.id } });

      const allRules = (await prisma.rule.findMany({ where: { shopDomain } })).map(
        dbRuleToValidationRule
      );
      const sync = await syncRulesToShopify(shopDomain, allRules);

      return res.json({ deleted: true, sync });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Failed to delete rule" });
    }
  });

  // Parse CSV / newline list of ZIP codes (Pro+ feature)
  app.post("/api/tools/parse-zips", async (req, res) => {
    const shopDomain = resolveShopDomain(req);
    const shop = await ensureShopExists(shopDomain);
    const plan = getPlanDefinition(shop.plan);

    if (!plan.allowCsvImport) {
      return res.status(402).json({
        error: "CSV/Bulk ZIP import requires the Pro or Plus plan.",
        upgradeRequired: true,
      });
    }

    const rawText = typeof req.body?.text === "string" ? req.body.text : "";
    const tokens = rawText
      .split(/[\r\n,;]+/)
      .map((t: string) => t.trim().toUpperCase())
      .filter((t: string) => /^[A-Z0-9\-\*]{2,15}$/.test(t));

    const unique = Array.from(new Set(tokens));
    return res.json({ zips: unique, count: unique.length });
  });

  // Live Checkout Rule Simulator
  app.post("/api/simulate", async (req, res) => {
    try {
      const shopDomain = resolveShopDomain(req);
      await ensureShopExists(shopDomain);
      const dbRules = await prisma.rule.findMany({
        where: { shopDomain },
        orderBy: [{ priority: "asc" }],
      });
      const rules = dbRules.map(dbRuleToValidationRule);
      const cartInput = req.body as CartValidationInput;

      const result = simulateCheckoutRules(cartInput, rules);
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Simulation failed" });
    }
  });

  // Billing plan upgrade / switch
  app.post("/api/billing/subscribe", async (req, res) => {
    try {
      const shopDomain = resolveShopDomain(req);
      await ensureShopExists(shopDomain);
      const planKey = req.body?.plan as PlanKey;
      if (!planKey || !(planKey in PLANS)) {
        return res.status(400).json({ error: "Invalid plan key" });
      }
      const result = await createBillingSubscription(shopDomain, planKey);
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Billing failed" });
    }
  });

  // Serve built Vite client in production
  const clientDist = path.resolve(process.cwd(), "dist", "client");
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  return app;
}
