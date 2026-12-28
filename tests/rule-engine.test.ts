import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  evaluateCheckoutRules,
  isPoBoxAddress,
  matchesZipPattern,
  serializeRulesForMetafield,
  simulateCheckoutRules,
} from "../shared/rule-engine.js";
import { run } from "../extensions/rulegate-validation/src/cart_validations_generate_run.js";
import { verifyShopifyWebhookHmac } from "../server/webhooks.js";
import type { CartValidationInput, ValidationRule } from "../shared/types.js";

function baseCart(overrides?: Partial<CartValidationInput["cart"]>): CartValidationInput {
  return {
    cart: {
      buyerIdentity: { isAuthenticated: true, purchasingCompany: null },
      cost: { subtotalAmount: { amount: "120.00", currencyCode: "USD" } },
      lines: [
        {
          id: "line-1",
          quantity: 2,
          merchandise: {
            __typename: "ProductVariant",
            sku: "BATT-01",
            product: { id: "prod-1", tags: ["hazmat", "lithium-battery"] },
          },
        },
      ],
      deliveryGroups: [
        {
          deliveryAddress: {
            address1: "742 Evergreen Terrace",
            city: "Austin",
            provinceCode: "TX",
            countryCode: "US",
            zip: "78701",
          },
        },
      ],
      ...overrides,
    },
    buyerJourney: { step: "CHECKOUT_COMPLETION" },
  };
}

describe("RuleGate Core Engine", () => {
  it("detects PO Boxes and APO/FPO without false positives on normal street names", () => {
    expect(isPoBoxAddress({ address1: "P.O. Box 123" })).toBe(true);
    expect(isPoBoxAddress({ address1: "PO Box 998" })).toBe(true);
    expect(isPoBoxAddress({ address1: "Post Office Box 42" })).toBe(true);
    expect(isPoBoxAddress({ address1: "123 Main St", address2: "PMB #44" })).toBe(true);
    expect(isPoBoxAddress({ address1: "Unit 2050 Box 4190", city: "APO" }, true)).toBe(true);
    // Must NOT falsely flag normal streets containing "Box"
    expect(isPoBoxAddress({ address1: "120 Boxwood Lane" })).toBe(false);
    expect(isPoBoxAddress({ address1: "450 Gearbox Ave" })).toBe(false);
  });

  it("matches exact ZIP, ZIP+4, wildcard prefix, and numeric ZIP range", () => {
    expect(matchesZipPattern("90210", ["90210"])).toBe(true);
    expect(matchesZipPattern("90210-1234", ["90210"])).toBe(true);
    expect(matchesZipPattern("99501", ["995*"])).toBe(true);
    expect(matchesZipPattern("96813", ["96701-96898"])).toBe(true);
    expect(matchesZipPattern("78701", ["96701-96898", "995*", "90210"])).toBe(false);
  });

  it("blocks hazmat items shipping to Hawaii/Alaska but allows Texas", () => {
    const rule: ValidationRule = {
      id: "r-geo",
      name: "No Hazmat to HI/AK",
      type: "GEO_RESTRICTION",
      enabled: true,
      priority: 10,
      config: {
        action: "BLOCK",
        provinces: ["HI", "AK"],
        zips: ["995*"],
        productFilter: { mode: "MATCH_TAGS", tags: ["hazmat"] },
      },
      errorMsg: "Hazmat cannot ship to HI/AK",
      target: "cart",
    };

    const hawaiiCart = baseCart({
      deliveryGroups: [
        {
          deliveryAddress: {
            address1: "400 Ala Moana Blvd",
            provinceCode: "HI",
            countryCode: "US",
            zip: "96813",
          },
        },
      ],
    });
    expect(evaluateCheckoutRules(hawaiiCart, [rule]).errors).toHaveLength(1);
    expect(evaluateCheckoutRules(baseCart(), [rule]).errors).toHaveLength(0);
  });

  it("enforces B2B-only minimum order subtotal without blocking D2C customers", () => {
    const rule: ValidationRule = {
      id: "r-b2b",
      name: "B2B Min $250",
      type: "SUBTOTAL_LIMIT",
      enabled: true,
      priority: 20,
      config: { minAmount: 250, customerScope: "B2B_ONLY" },
      errorMsg: "Minimum B2B order is $250",
      target: "cart",
    };

    // D2C with $120 -> allowed
    expect(evaluateCheckoutRules(baseCart(), [rule]).errors).toHaveLength(0);

    // B2B with $120 -> blocked
    const b2bLow = baseCart({
      buyerIdentity: {
        isAuthenticated: true,
        purchasingCompany: { company: { id: "gid://shopify/Company/1" } },
      },
    });
    expect(evaluateCheckoutRules(b2bLow, [rule]).errors).toHaveLength(1);

    // B2B with $300 -> allowed
    const b2bOk = baseCart({
      buyerIdentity: {
        isAuthenticated: true,
        purchasingCompany: { company: { id: "gid://shopify/Company/1" } },
      },
      cost: { subtotalAmount: { amount: "300.00", currencyCode: "USD" } },
    });
    expect(evaluateCheckoutRules(b2bOk, [rule]).errors).toHaveLength(0);
  });

  it("enforces case-pack multiples and quantity limits", () => {
    const casePackRule: ValidationRule = {
      id: "r-pack",
      name: "Case Pack 6",
      type: "CASE_PACK",
      enabled: true,
      priority: 30,
      config: { multipleOf: 6, minQuantity: 6 },
      errorMsg: "Order in multiples of 6",
      target: "cart",
    };

    // Qty 2 -> blocked
    expect(evaluateCheckoutRules(baseCart(), [casePackRule]).errors).toHaveLength(1);

    // Qty 12 -> allowed
    const okPack = baseCart({
      lines: [
        {
          id: "l1",
          quantity: 12,
          merchandise: { sku: "BATT-01", product: { tags: ["wholesale"] } },
        },
      ],
    });
    expect(evaluateCheckoutRules(okPack, [casePackRule]).errors).toHaveLength(0);
  });

  it("executes Shopify Function run() from serialized metafield JSON and fails open on malformed JSON", () => {
    const rule: ValidationRule = {
      id: "r-po",
      name: "Block PO Boxes",
      type: "PO_BOX",
      enabled: true,
      priority: 5,
      config: { blockMilitaryApoFpo: true },
      errorMsg: "No PO Boxes",
      target: "$.cart.deliveryGroups[0].deliveryAddress.address1",
    };

    const payload = serializeRulesForMetafield([rule]);
    const input = baseCart({
      deliveryGroups: [{ deliveryAddress: { address1: "PO Box 555", countryCode: "US" } }],
    });
    input.validation = { metafield: { value: payload } };

    const res = run(input);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].localizedMessage).toBe("No PO Boxes");

    // Malformed metafield fails open safely
    input.validation = { metafield: { value: "{invalid json" } };
    expect(run(input).errors).toHaveLength(0);
  });

  it("returns detailed traces in simulateCheckoutRules", () => {
    const rules: ValidationRule[] = [
      {
        id: "r1",
        name: "Max 1 Unit",
        type: "QUANTITY_LIMIT",
        enabled: true,
        priority: 1,
        config: { scope: "CART_TOTAL", maxQuantity: 1 },
        errorMsg: "Max 1 unit",
        target: "cart",
      },
    ];
    const sim = simulateCheckoutRules(baseCart(), rules);
    expect(sim.blocked).toBe(true);
    expect(sim.traces[0].triggered).toBe(true);
  });
});

describe("Shopify Webhook HMAC Verification", () => {
  it("validates genuine HMAC-SHA256 signatures and rejects tampered payloads", () => {
    process.env.SHOPIFY_API_SECRET = "test_secret_key_123";
    const body = Buffer.from(JSON.stringify({ shop_domain: "acme.myshopify.com" }));
    const validHmac = crypto
      .createHmac("sha256", "test_secret_key_123")
      .update(body)
      .digest("base64");

    expect(verifyShopifyWebhookHmac(body, validHmac)).toBe(true);
    expect(verifyShopifyWebhookHmac(body, "tampered_hmac_value")).toBe(false);
    expect(verifyShopifyWebhookHmac(body, undefined)).toBe(false);
  });
});
