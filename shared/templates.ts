import type { RuleConfig, RuleType } from "./types.js";

export interface RuleTemplate {
  key: string;
  title: string;
  category: string;
  description: string;
  name: string;
  type: RuleType;
  priority: number;
  config: RuleConfig;
  errorMsg: string;
  target: string;
}

export const RULE_TEMPLATES: RuleTemplate[] = [
  {
    key: "block-po-box",
    title: "Block PO Boxes & APO/FPO",
    category: "Shipping Protection",
    description: "Prevents FedEx/UPS/DHL delivery failures by blocking PO Box and military addresses at checkout.",
    name: "Block PO Boxes & Military Addresses",
    type: "PO_BOX",
    priority: 10,
    config: {
      blockMilitaryApoFpo: true,
      exemptCountries: [],
      customerScope: "ALL",
      productFilter: { mode: "ALL_PRODUCTS" },
    },
    errorMsg: "We cannot ship to PO Boxes or APO/FPO addresses. Please enter a physical street address.",
    target: "$.cart.deliveryGroups[0].deliveryAddress.address1",
  },
  {
    key: "hazmat-ak-hi-pr",
    title: "Restrict Non-Contiguous US (AK, HI, PR)",
    category: "Compliance & Hazmat",
    description: "Blocks lithium batteries, aerosols, or oversized items from shipping to Alaska, Hawaii, or Puerto Rico.",
    name: "Restrict Hazmat Items to Contiguous US",
    type: "GEO_RESTRICTION",
    priority: 20,
    config: {
      action: "BLOCK",
      countries: [],
      provinces: ["AK", "HI", "PR"],
      zips: ["995*", "967*", "968*", "006*", "007*", "009*"],
      customerScope: "ALL",
      productFilter: { mode: "MATCH_TAGS", tags: ["hazmat", "lithium-battery"] },
    },
    errorMsg: "One or more hazardous/oversized items in your cart cannot be shipped to AK, HI, or PR.",
    target: "cart",
  },
  {
    key: "b2b-minimum-order",
    title: "B2B Wholesale Minimum Order ($250)",
    category: "B2B & Wholesale",
    description: "Requires wholesale/B2B company accounts to meet a $250 minimum order subtotal before checkout.",
    name: "B2B Wholesale Minimum ($250)",
    type: "SUBTOTAL_LIMIT",
    priority: 30,
    config: {
      minAmount: 250,
      customerScope: "B2B_ONLY",
      productFilter: { mode: "ALL_PRODUCTS" },
    },
    errorMsg: "Wholesale orders require a minimum subtotal of $250.00 before checkout.",
    target: "cart",
  },
  {
    key: "case-pack-6",
    title: "Wholesale Case-Pack Multiples (6x)",
    category: "B2B & Wholesale",
    description: "Enforces ordering in case-pack multiples of 6 units per wholesale SKU.",
    name: "Wholesale Case-Pack Multiples (6 units)",
    type: "CASE_PACK",
    priority: 40,
    config: {
      multipleOf: 6,
      minQuantity: 6,
      customerScope: "B2B_ONLY",
      productFilter: { mode: "ALL_PRODUCTS" },
    },
    errorMsg: "Wholesale items must be ordered in case-pack multiples of 6 units.",
    target: "cart",
  },
  {
    key: "limited-drop-max-2",
    title: "Limited Drop Limit (Max 2 per Item)",
    category: "Fraud & Inventory",
    description: "Prevents resellers and bots from buying more than 2 units of limited-edition SKUs.",
    name: "Max 2 Units per Limited Item",
    type: "QUANTITY_LIMIT",
    priority: 50,
    config: {
      scope: "PER_LINE",
      maxQuantity: 2,
      customerScope: "ALL",
      productFilter: { mode: "MATCH_TAGS", tags: ["limited-drop"] },
    },
    errorMsg: "Limited-edition items are restricted to a maximum of 2 units per order.",
    target: "cart",
  },
];
