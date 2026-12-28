import { PLANS, type PlanKey } from "../shared/types.js";
import { prisma } from "./db.js";

const API_VERSION = process.env.SHOPIFY_API_VERSION || "2026-01";

export function getPlanDefinition(planKey: string) {
  if (planKey in PLANS) {
    return PLANS[planKey as PlanKey];
  }
  return PLANS.free;
}

export async function checkRuleCreationLimit(shopDomain: string, willBeEnabled: boolean) {
  const shop = await prisma.shop.findUnique({ where: { shopDomain } });
  const plan = getPlanDefinition(shop?.plan ?? "free");
  if (!willBeEnabled || plan.maxActiveRules < 0) {
    return { allowed: true, plan };
  }

  const activeCount = await prisma.rule.count({
    where: { shopDomain, enabled: true },
  });

  if (activeCount >= plan.maxActiveRules) {
    return {
      allowed: false,
      plan,
      reason: `Your ${plan.name} plan allows up to ${plan.maxActiveRules} active rule(s). Upgrade to Starter or Pro to activate more rules.`,
    };
  }

  return { allowed: true, plan };
}

export interface BillingCheckoutResult {
  mode: "shopify" | "demo";
  plan: PlanKey;
  confirmationUrl?: string;
  activated: boolean;
  error?: string;
}

/**
 * Creates a Shopify App Subscription via GraphQL Billing API (7-day free trial, 30-day cycle).
 * In DEMO_MODE (no live accessToken), immediately switches the local shop plan so billing limits can be tested.
 */
export async function createBillingSubscription(
  shopDomain: string,
  targetPlan: PlanKey
): Promise<BillingCheckoutResult> {
  const planDef = PLANS[targetPlan];
  const shop = await prisma.shop.findUnique({ where: { shopDomain } });

  if (!shop || !shop.accessToken || targetPlan === "free") {
    await prisma.shop.update({
      where: { shopDomain },
      data: {
        plan: targetPlan,
        billingSubscription: targetPlan === "free" ? null : `demo-sub-${targetPlan}-${Date.now()}`,
      },
    });
    return {
      mode: "demo",
      plan: targetPlan,
      activated: true,
    };
  }

  const returnUrl = `${process.env.SHOPIFY_APP_URL || "https://app.rulegate.io"}/api/billing/confirm?shop=${encodeURIComponent(shopDomain)}&plan=${targetPlan}`;
  const isTest = process.env.SHOPIFY_BILLING_TEST_MODE !== "false";

  const endpoint = `https://${shopDomain}/admin/api/${API_VERSION}/graphql.json`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": shop.accessToken,
    },
    body: JSON.stringify({
      query: `#graphql
        mutation CreateSubscription(
          $name: String!
          $returnUrl: URL!
          $trialDays: Int!
          $test: Boolean!
          $lineItems: [AppSubscriptionLineItemInput!]!
        ) {
          appSubscriptionCreate(
            name: $name
            returnUrl: $returnUrl
            trialDays: $trialDays
            test: $test
            lineItems: $lineItems
          ) {
            appSubscription {
              id
              status
            }
            confirmationUrl
            userErrors {
              field
              message
            }
          }
        }`,
      variables: {
        name: `RuleGate ${planDef.name}`,
        returnUrl,
        trialDays: planDef.trialDays,
        test: isTest,
        lineItems: [
          {
            plan: {
              appRecurringPricingDetails: {
                price: { amount: planDef.priceUsd, currencyCode: "USD" },
                interval: "EVERY_30_DAYS",
              },
            },
          },
        ],
      },
    }),
  });

  const json = (await res.json()) as {
    data?: {
      appSubscriptionCreate?: {
        confirmationUrl?: string;
        appSubscription?: { id: string };
        userErrors?: Array<{ message: string }>;
      };
    };
  };

  const payload = json.data?.appSubscriptionCreate;
  if (payload?.userErrors?.length) {
    return {
      mode: "shopify",
      plan: targetPlan,
      activated: false,
      error: payload.userErrors.map((e) => e.message).join("; "),
    };
  }

  return {
    mode: "shopify",
    plan: targetPlan,
    confirmationUrl: payload?.confirmationUrl,
    activated: false,
  };
}
