import { serializeRulesForMetafield } from "../shared/rule-engine.js";
import type { ValidationRule } from "../shared/types.js";
import { prisma } from "./db.js";

const API_VERSION = process.env.SHOPIFY_API_VERSION || "2026-01";
const METAFIELD_NAMESPACE = "$app:rulegate";
const METAFIELD_KEY = "rules_config";

export interface SyncResult {
  synced: boolean;
  mode: "shopify" | "demo";
  validationId?: string | null;
  payloadBytes: number;
  activeRuleCount: number;
  error?: string;
}

async function shopifyAdminGraphQL<T>(
  shopDomain: string,
  accessToken: string,
  query: string,
  variables: Record<string, unknown> = {}
): Promise<T> {
  const endpoint = `https://${shopDomain}/admin/api/${API_VERSION}/graphql.json`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": accessToken,
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    throw new Error(`Shopify GraphQL HTTP ${res.status}: ${await res.text()}`);
  }

  const json = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (json.errors?.length) {
    throw new Error(json.errors.map((e) => e.message).join("; "));
  }
  if (!json.data) {
    throw new Error("Shopify GraphQL returned empty data");
  }
  return json.data;
}

async function findRuleGateFunctionId(
  shopDomain: string,
  accessToken: string
): Promise<string | null> {
  const data = await shopifyAdminGraphQL<{
    shopifyFunctions: {
      nodes: Array<{ id: string; title: string; apiType: string }>;
    };
  }>(
    shopDomain,
    accessToken,
    `#graphql
      query GetValidationFunctions {
        shopifyFunctions(first: 25) {
          nodes {
            id
            title
            apiType
          }
        }
      }`
  );

  const fn = data.shopifyFunctions.nodes.find(
    (node) => node.apiType === "cart_and_checkout_validation"
  );
  return fn?.id ?? null;
}

/**
 * Syncs all active rules into the Shopify Cart Validation Function's metafield.
 * Shopify Functions read this JSON metafield at <5ms inside Shopify's WASM runtime.
 */
export async function syncRulesToShopify(
  shopDomain: string,
  rules: ValidationRule[]
): Promise<SyncResult> {
  const serialized = serializeRulesForMetafield(rules);
  const payloadBytes = Buffer.byteLength(serialized, "utf8");
  const activeRuleCount = rules.filter((r) => r.enabled).length;

  const shop = await prisma.shop.findUnique({ where: { shopDomain } });
  if (!shop || !shop.accessToken) {
    return {
      synced: true,
      mode: "demo",
      validationId: shop?.validationId ?? "gid://shopify/Validation/demo-local",
      payloadBytes,
      activeRuleCount,
    };
  }

  try {
    let validationId = shop.validationId;

    if (!validationId) {
      const functionId = await findRuleGateFunctionId(shopDomain, shop.accessToken);
      if (!functionId) {
        return {
          synced: false,
          mode: "shopify",
          payloadBytes,
          activeRuleCount,
          error: "RuleGate Cart Validation Function not found. Deploy extension via Shopify CLI first.",
        };
      }

      const createRes = await shopifyAdminGraphQL<{
        validationCreate: {
          validation?: { id: string } | null;
          userErrors: Array<{ field?: string[]; message: string }>;
        };
      }>(
        shopDomain,
        shop.accessToken,
        `#graphql
          mutation CreateRuleGateValidation($validation: ValidationCreateInput!) {
            validationCreate(validation: $validation) {
              validation {
                id
              }
              userErrors {
                field
                message
              }
            }
          }`,
        {
          validation: {
            functionId,
            title: "RuleGate Checkout Rules",
            enable: true,
            blockOnFailure: shop.blockOnFailure,
            metafields: [
              {
                namespace: METAFIELD_NAMESPACE,
                key: METAFIELD_KEY,
                type: "json",
                value: serialized,
              },
            ],
          },
        }
      );

      if (createRes.validationCreate.userErrors.length > 0) {
        return {
          synced: false,
          mode: "shopify",
          payloadBytes,
          activeRuleCount,
          error: createRes.validationCreate.userErrors.map((e) => e.message).join("; "),
        };
      }

      validationId = createRes.validationCreate.validation?.id ?? null;
      if (validationId) {
        await prisma.shop.update({
          where: { shopDomain },
          data: { validationId },
        });
      }
    } else {
      const updateRes = await shopifyAdminGraphQL<{
        validationUpdate: {
          validation?: { id: string } | null;
          userErrors: Array<{ field?: string[]; message: string }>;
        };
      }>(
        shopDomain,
        shop.accessToken,
        `#graphql
          mutation UpdateRuleGateValidation($id: ID!, $validation: ValidationUpdateInput!) {
            validationUpdate(id: $id, validation: $validation) {
              validation {
                id
              }
              userErrors {
                field
                message
              }
            }
          }`,
        {
          id: validationId,
          validation: {
            enable: activeRuleCount > 0,
            blockOnFailure: shop.blockOnFailure,
            metafields: [
              {
                namespace: METAFIELD_NAMESPACE,
                key: METAFIELD_KEY,
                type: "json",
                value: serialized,
              },
            ],
          },
        }
      );

      if (updateRes.validationUpdate.userErrors.length > 0) {
        return {
          synced: false,
          mode: "shopify",
          validationId,
          payloadBytes,
          activeRuleCount,
          error: updateRes.validationUpdate.userErrors.map((e) => e.message).join("; "),
        };
      }
    }

    return {
      synced: true,
      mode: "shopify",
      validationId,
      payloadBytes,
      activeRuleCount,
    };
  } catch (err) {
    return {
      synced: false,
      mode: "shopify",
      payloadBytes,
      activeRuleCount,
      error: err instanceof Error ? err.message : "Unknown Shopify sync error",
    };
  }
}
