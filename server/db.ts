import { PrismaClient } from "@prisma/client";
import { RULE_TEMPLATES } from "../shared/templates.js";
import type { RuleConfig, RuleType, ValidationRule } from "../shared/types.js";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export function dbRuleToValidationRule(row: {
  id: string;
  name: string;
  type: string;
  enabled: boolean;
  priority: number;
  configJson: string;
  errorMsg: string;
  target: string;
}): ValidationRule {
  let config: RuleConfig = {};
  try {
    config = JSON.parse(row.configJson) as RuleConfig;
  } catch {
    config = {};
  }
  return {
    id: row.id,
    name: row.name,
    type: row.type as RuleType,
    enabled: row.enabled,
    priority: row.priority,
    config,
    errorMsg: row.errorMsg,
    target: row.target,
  };
}

export async function ensureShopExists(shopDomain: string) {
  const existing = await prisma.shop.findUnique({ where: { shopDomain } });
  if (existing) return existing;

  const isDemo = process.env.DEMO_MODE === "true";
  const created = await prisma.shop.create({
    data: {
      shopDomain,
      plan: isDemo ? "pro" : "free",
    },
  });

  // Seed 2 starter rules on first demo boot so merchants can test Simulator immediately
  if (isDemo) {
    const poBoxTpl = RULE_TEMPLATES[0];
    const hazmatTpl = RULE_TEMPLATES[1];
    await prisma.rule.createMany({
      data: [
        {
          shopDomain,
          name: poBoxTpl.name,
          type: poBoxTpl.type,
          enabled: true,
          priority: poBoxTpl.priority,
          configJson: JSON.stringify(poBoxTpl.config),
          errorMsg: poBoxTpl.errorMsg,
          target: poBoxTpl.target,
        },
        {
          shopDomain,
          name: hazmatTpl.name,
          type: hazmatTpl.type,
          enabled: true,
          priority: hazmatTpl.priority,
          configJson: JSON.stringify(hazmatTpl.config),
          errorMsg: hazmatTpl.errorMsg,
          target: hazmatTpl.target,
        },
      ],
    });
  }

  return created;
}
