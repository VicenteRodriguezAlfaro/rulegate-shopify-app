import crypto from "node:crypto";
import type { Request, Response } from "express";
import { prisma } from "./db.js";

/**
 * Verifies Shopify X-Shopify-Hmac-Sha256 header using constant-time comparison.
 */
export function verifyShopifyWebhookHmac(rawBody: Buffer, hmacHeader: string | undefined): boolean {
  const secret = process.env.SHOPIFY_API_SECRET || "";
  if (!secret || !hmacHeader) return false;

  const computed = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("base64");

  const a = Buffer.from(computed);
  const b = Buffer.from(hmacHeader);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function handleAppUninstalledWebhook(req: Request, res: Response) {
  const rawBody = req.body as Buffer;
  const hmac = req.header("X-Shopify-Hmac-Sha256");

  if (!verifyShopifyWebhookHmac(rawBody, hmac)) {
    return res.status(401).json({ error: "Invalid webhook HMAC signature" });
  }

  const shopDomain = req.header("X-Shopify-Shop-Domain");
  if (shopDomain) {
    await prisma.shop.updateMany({
      where: { shopDomain },
      data: { accessToken: "", validationId: null, plan: "free", billingSubscription: null },
    });
  }

  return res.status(200).json({ ok: true });
}

/**
 * Mandatory Shopify GDPR Compliance Webhooks:
 * - customers/data_request
 * - customers/redact
 * - shop/redact
 * RuleGate does not store customer PII (only store-level checkout rules).
 */
export async function handleComplianceWebhook(req: Request, res: Response) {
  const rawBody = req.body as Buffer;
  const hmac = req.header("X-Shopify-Hmac-Sha256");

  if (!verifyShopifyWebhookHmac(rawBody, hmac)) {
    return res.status(401).json({ error: "Invalid webhook HMAC signature" });
  }

  const topic = req.header("X-Shopify-Topic") || "";
  const shopDomain = req.header("X-Shopify-Shop-Domain");

  if (topic === "shop/redact" && shopDomain) {
    await prisma.shop.deleteMany({ where: { shopDomain } });
  }

  // customers/data_request & customers/redact: RuleGate stores zero customer PII.
  return res.status(200).json({ ok: true, topic });
}
