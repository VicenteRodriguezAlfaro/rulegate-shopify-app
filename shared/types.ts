export type RuleType =
  | "PO_BOX"
  | "GEO_RESTRICTION"
  | "SUBTOTAL_LIMIT"
  | "QUANTITY_LIMIT"
  | "CASE_PACK";

export type CustomerScope = "ALL" | "B2B_ONLY" | "D2C_ONLY";

export type PlanKey = "free" | "starter" | "pro" | "plus";

export interface PlanDefinition {
  key: PlanKey;
  name: string;
  priceUsd: number;
  trialDays: number;
  maxActiveRules: number; // -1 = unlimited
  allowCsvImport: boolean;
  allowB2bTargeting: boolean;
  description: string;
}

export const PLANS: Record<PlanKey, PlanDefinition> = {
  free: {
    key: "free",
    name: "Free (Dev / Starter Test)",
    priceUsd: 0,
    trialDays: 0,
    maxActiveRules: 1,
    allowCsvImport: false,
    allowB2bTargeting: false,
    description: "1 active checkout rule for testing and small stores.",
  },
  starter: {
    key: "starter",
    name: "Starter",
    priceUsd: 4.99,
    trialDays: 7,
    maxActiveRules: 5,
    allowCsvImport: false,
    allowB2bTargeting: true,
    description: "Up to 5 active rules, PO Box blocker, and state/ZIP limits.",
  },
  pro: {
    key: "pro",
    name: "Pro",
    priceUsd: 11.99,
    trialDays: 7,
    maxActiveRules: -1,
    allowCsvImport: true,
    allowB2bTargeting: true,
    description: "Unlimited rules, CSV ZIP code import, B2B MOQ & case packs.",
  },
  plus: {
    key: "plus",
    name: "Plus & Enterprise",
    priceUsd: 24.99,
    trialDays: 7,
    maxActiveRules: -1,
    allowCsvImport: true,
    allowB2bTargeting: true,
    description: "Unlimited rules, priority SLA, custom compliance onboarding.",
  },
};

export interface ProductFilter {
  mode: "ALL_PRODUCTS" | "MATCH_SKUS" | "MATCH_TAGS";
  skus?: string[];
  tags?: string[];
}

export interface PoBoxConfig {
  blockMilitaryApoFpo?: boolean;
  exemptCountries?: string[];
  customerScope?: CustomerScope;
  productFilter?: ProductFilter;
}

export interface GeoRestrictionConfig {
  action: "BLOCK" | "ALLOW_ONLY";
  countries?: string[]; // ISO-2 e.g. ["US", "CA"]
  provinces?: string[]; // State/Province codes e.g. ["AK", "HI", "PR"]
  zips?: string[]; // Exact ("90210"), prefix ("995*"), or numeric range ("96701-96898")
  customerScope?: CustomerScope;
  productFilter?: ProductFilter;
}

export interface SubtotalLimitConfig {
  minAmount?: number;
  maxAmount?: number;
  customerScope?: CustomerScope;
  productFilter?: ProductFilter;
}

export interface QuantityLimitConfig {
  scope: "CART_TOTAL" | "PER_LINE";
  minQuantity?: number;
  maxQuantity?: number;
  customerScope?: CustomerScope;
  productFilter?: ProductFilter;
}

export interface CasePackConfig {
  multipleOf: number;
  minQuantity?: number;
  customerScope?: CustomerScope;
  productFilter?: ProductFilter;
}

export type RuleConfig =
  | PoBoxConfig
  | GeoRestrictionConfig
  | SubtotalLimitConfig
  | QuantityLimitConfig
  | CasePackConfig;

export interface ValidationRule {
  id: string;
  name: string;
  type: RuleType;
  enabled: boolean;
  priority: number;
  config: RuleConfig;
  errorMsg: string;
  target: string;
}

export interface MetafieldPayload {
  version: number;
  rules: ValidationRule[];
}

// Mirrors Shopify cart.validations.generate.run GraphQL Input shape
export interface CartAddressInput {
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
  provinceCode?: string | null;
  countryCode?: string | null;
  zip?: string | null;
}

export interface CartLineInput {
  id: string;
  quantity: number;
  merchandise?: {
    __typename?: string;
    id?: string;
    sku?: string | null;
    product?: {
      id?: string;
      title?: string;
      hasAnyTag?: boolean;
      tags?: string[];
    };
  } | null;
}

export interface CartValidationInput {
  cart: {
    buyerIdentity?: {
      isAuthenticated?: boolean;
      email?: string | null;
      purchasingCompany?: {
        company?: {
          id?: string;
          name?: string;
        } | null;
      } | null;
      customer?: {
        id?: string;
        numberOfOrders?: number;
      } | null;
    } | null;
    cost: {
      subtotalAmount: {
        amount: string;
        currencyCode: string;
      };
    };
    lines: CartLineInput[];
    deliveryGroups: Array<{
      deliveryAddress?: CartAddressInput | null;
    }>;
  };
  buyerJourney?: {
    step?: "CART_INTERACTION" | "CHECKOUT_INTERACTION" | "CHECKOUT_COMPLETION" | string;
  } | null;
  validation?: {
    metafield?: {
      value?: string | null;
    } | null;
  } | null;
}

export interface FunctionValidationError {
  localizedMessage: string;
  target: string;
}

export interface FunctionRunResult {
  errors: FunctionValidationError[];
}

export interface SimulationTrace {
  ruleId: string;
  ruleName: string;
  ruleType: RuleType;
  triggered: boolean;
  reason: string;
  errorMessage?: string;
}

export interface SimulationResult {
  blocked: boolean;
  errors: FunctionValidationError[];
  traces: SimulationTrace[];
}
