import type {
  CartAddressInput,
  CartLineInput,
  CartValidationInput,
  CasePackConfig,
  CustomerScope,
  FunctionRunResult,
  FunctionValidationError,
  GeoRestrictionConfig,
  MetafieldPayload,
  PoBoxConfig,
  ProductFilter,
  QuantityLimitConfig,
  SimulationResult,
  SimulationTrace,
  SubtotalLimitConfig,
  ValidationRule,
} from "./types.js";

const PO_BOX_REGEX =
  /\b(?:p\.?\s*o\.?\s*box|post\s*office\s*box|p\.?\s*o\.?\s*b\.?|postal\s*box|locked\s*bag|pmb\s*#?\d+|box\s+#?\d+)\b/i;

const MILITARY_APO_FPO_REGEX = /\b(?:a\.?p\.?o\.?|f\.?p\.?o\.?|d\.?p\.?o\.?)\b/i;

export function normalizeCode(value?: string | null): string {
  return (value ?? "").trim().toUpperCase();
}

export function normalizeZip(value?: string | null): string {
  return (value ?? "").trim().toUpperCase().replace(/\s+/g, "");
}

export function matchesZipPattern(zipRaw: string | null | undefined, patterns: string[]): boolean {
  const zip = normalizeZip(zipRaw);
  if (!zip || patterns.length === 0) return false;

  // Extract 5-digit US numeric prefix if present (e.g. "90210-1234" -> 90210)
  const usBaseMatch = /^(\d{5})/.exec(zip);
  const usNumericZip = usBaseMatch ? Number.parseInt(usBaseMatch[1], 10) : null;

  for (const rawPattern of patterns) {
    const pattern = normalizeZip(rawPattern);
    if (!pattern) continue;

    // Range pattern: e.g. "96701-96898"
    const rangeMatch = /^(\d{5})-(\d{5})$/.exec(pattern);
    if (rangeMatch && usNumericZip !== null) {
      const start = Number.parseInt(rangeMatch[1], 10);
      const end = Number.parseInt(rangeMatch[2], 10);
      if (usNumericZip >= start && usNumericZip <= end) {
        return true;
      }
      continue;
    }

    // Wildcard prefix pattern: e.g. "995*" or "M5V*"
    if (pattern.endsWith("*")) {
      const prefix = pattern.slice(0, -1);
      if (prefix && zip.startsWith(prefix)) {
        return true;
      }
      continue;
    }

    // Exact match (also matches US 5-digit pattern against ZIP+4 like "90210-1234")
    if (zip === pattern || (usBaseMatch && usBaseMatch[1] === pattern)) {
      return true;
    }
  }

  return false;
}

export function isPoBoxAddress(
  address: CartAddressInput | null | undefined,
  blockMilitaryApoFpo = false
): boolean {
  if (!address) return false;
  const combined = `${address.address1 ?? ""} ${address.address2 ?? ""}`.trim();
  if (!combined) return false;
  if (PO_BOX_REGEX.test(combined)) return true;
  if (blockMilitaryApoFpo) {
    const cityAndAddr = `${combined} ${address.city ?? ""}`;
    if (MILITARY_APO_FPO_REGEX.test(cityAndAddr)) return true;
  }
  return false;
}

function matchesCustomerScope(
  input: CartValidationInput,
  scope: CustomerScope = "ALL"
): boolean {
  if (scope === "ALL") return true;
  const isB2b = Boolean(input.cart.buyerIdentity?.purchasingCompany?.company?.id);
  if (scope === "B2B_ONLY") return isB2b;
  if (scope === "D2C_ONLY") return !isB2b;
  return true;
}

function getMatchingLines(lines: CartLineInput[], filter?: ProductFilter): CartLineInput[] {
  if (!filter || filter.mode === "ALL_PRODUCTS") {
    return lines;
  }

  if (filter.mode === "MATCH_SKUS") {
    const skuSet = new Set((filter.skus ?? []).map((s) => normalizeCode(s)).filter(Boolean));
    if (skuSet.size === 0) return [];
    return lines.filter((line) => {
      const sku = normalizeCode(line.merchandise?.sku);
      return sku !== "" && skuSet.has(sku);
    });
  }

  if (filter.mode === "MATCH_TAGS") {
    const tagSet = new Set((filter.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean));
    if (tagSet.size === 0) return [];
    return lines.filter((line) => {
      const product = line.merchandise?.product;
      if (!product) return false;
      if (Array.isArray(product.tags)) {
        return product.tags.some((t) => tagSet.has(t.trim().toLowerCase()));
      }
      // In Shopify Functions, hasAnyTag can be pre-evaluated via GraphQL query
      if (typeof product.hasAnyTag === "boolean") {
        return product.hasAnyTag;
      }
      return false;
    });
  }

  return lines;
}

function evaluateRule(
  rule: ValidationRule,
  input: CartValidationInput
): { triggered: boolean; reason: string } {
  if (!rule.enabled) {
    return { triggered: false, reason: "Rule is disabled" };
  }

  const lines = input.cart.lines ?? [];
  const addresses = (input.cart.deliveryGroups ?? [])
    .map((g) => g.deliveryAddress)
    .filter((a): a is CartAddressInput => Boolean(a));

  switch (rule.type) {
    case "PO_BOX": {
      const cfg = rule.config as PoBoxConfig;
      if (!matchesCustomerScope(input, cfg.customerScope)) {
        return { triggered: false, reason: "Customer scope did not match" };
      }
      const matchingLines = getMatchingLines(lines, cfg.productFilter);
      if (matchingLines.length === 0) {
        return { triggered: false, reason: "No matching products in cart" };
      }

      const exemptSet = new Set((cfg.exemptCountries ?? []).map(normalizeCode).filter(Boolean));
      for (const addr of addresses) {
        const country = normalizeCode(addr.countryCode);
        if (country && exemptSet.has(country)) {
          continue;
        }
        if (isPoBoxAddress(addr, Boolean(cfg.blockMilitaryApoFpo))) {
          return {
            triggered: true,
            reason: `Detected PO Box / restricted address in "${addr.address1 ?? ""} ${addr.address2 ?? ""}"`.trim(),
          };
        }
      }
      return { triggered: false, reason: "Shipping address is not a PO Box" };
    }

    case "GEO_RESTRICTION": {
      const cfg = rule.config as GeoRestrictionConfig;
      if (!matchesCustomerScope(input, cfg.customerScope)) {
        return { triggered: false, reason: "Customer scope did not match" };
      }
      const matchingLines = getMatchingLines(lines, cfg.productFilter);
      if (matchingLines.length === 0) {
        return { triggered: false, reason: "No matching products in cart" };
      }
      if (addresses.length === 0) {
        return { triggered: false, reason: "No delivery address provided yet" };
      }

      const countries = new Set((cfg.countries ?? []).map(normalizeCode).filter(Boolean));
      const provinces = new Set((cfg.provinces ?? []).map(normalizeCode).filter(Boolean));
      const zips = (cfg.zips ?? []).map((z) => z.trim()).filter(Boolean);

      for (const addr of addresses) {
        const addrCountry = normalizeCode(addr.countryCode);
        const addrProvince = normalizeCode(addr.provinceCode);

        const countryMatched = countries.size > 0 && countries.has(addrCountry);
        const provinceMatched = provinces.size > 0 && provinces.has(addrProvince);
        const zipMatched = zips.length > 0 && matchesZipPattern(addr.zip, zips);

        const locationMatched = countryMatched || provinceMatched || zipMatched;

        if (cfg.action === "BLOCK" && locationMatched) {
          return {
            triggered: true,
            reason: `Destination (${addrCountry}/${addrProvince}/${addr.zip ?? ""}) matched blocked geo rule`,
          };
        }

        if (cfg.action === "ALLOW_ONLY" && !locationMatched) {
          // Only trigger if at least some address field is present
          if (addrCountry || addrProvince || addr.zip) {
            return {
              triggered: true,
              reason: `Destination (${addrCountry}/${addrProvince}/${addr.zip ?? ""}) is outside allowed geo zones`,
            };
          }
        }
      }
      return { triggered: false, reason: "Destination passed geographic rules" };
    }

    case "SUBTOTAL_LIMIT": {
      const cfg = rule.config as SubtotalLimitConfig;
      if (!matchesCustomerScope(input, cfg.customerScope)) {
        return { triggered: false, reason: "Customer scope did not match" };
      }
      const matchingLines = getMatchingLines(lines, cfg.productFilter);
      if (matchingLines.length === 0) {
        return { triggered: false, reason: "No matching products in cart" };
      }
      const subtotal = Number.parseFloat(input.cart.cost?.subtotalAmount?.amount ?? "0");
      if (Number.isNaN(subtotal)) {
        return { triggered: false, reason: "Invalid subtotal amount" };
      }

      if (typeof cfg.minAmount === "number" && subtotal < cfg.minAmount) {
        return {
          triggered: true,
          reason: `Subtotal (${subtotal.toFixed(2)}) is below minimum (${cfg.minAmount.toFixed(2)})`,
        };
      }
      if (typeof cfg.maxAmount === "number" && subtotal > cfg.maxAmount) {
        return {
          triggered: true,
          reason: `Subtotal (${subtotal.toFixed(2)}) exceeds maximum (${cfg.maxAmount.toFixed(2)})`,
        };
      }
      return { triggered: false, reason: `Subtotal (${subtotal.toFixed(2)}) is within allowed range` };
    }

    case "QUANTITY_LIMIT": {
      const cfg = rule.config as QuantityLimitConfig;
      if (!matchesCustomerScope(input, cfg.customerScope)) {
        return { triggered: false, reason: "Customer scope did not match" };
      }
      const matchingLines = getMatchingLines(lines, cfg.productFilter);
      if (matchingLines.length === 0) {
        return { triggered: false, reason: "No matching products in cart" };
      }

      if (cfg.scope === "CART_TOTAL") {
        const totalQty = matchingLines.reduce((sum, l) => sum + (l.quantity ?? 0), 0);
        if (typeof cfg.minQuantity === "number" && totalQty < cfg.minQuantity) {
          return {
            triggered: true,
            reason: `Total quantity (${totalQty}) is below minimum (${cfg.minQuantity})`,
          };
        }
        if (typeof cfg.maxQuantity === "number" && totalQty > cfg.maxQuantity) {
          return {
            triggered: true,
            reason: `Total quantity (${totalQty}) exceeds maximum (${cfg.maxQuantity})`,
          };
        }
      } else {
        for (const line of matchingLines) {
          const qty = line.quantity ?? 0;
          if (typeof cfg.minQuantity === "number" && qty < cfg.minQuantity) {
            return {
              triggered: true,
              reason: `Line SKU ${line.merchandise?.sku ?? line.id} qty (${qty}) < min (${cfg.minQuantity})`,
            };
          }
          if (typeof cfg.maxQuantity === "number" && qty > cfg.maxQuantity) {
            return {
              triggered: true,
              reason: `Line SKU ${line.merchandise?.sku ?? line.id} qty (${qty}) > max (${cfg.maxQuantity})`,
            };
          }
        }
      }
      return { triggered: false, reason: "Quantities passed limits" };
    }

    case "CASE_PACK": {
      const cfg = rule.config as CasePackConfig;
      if (!matchesCustomerScope(input, cfg.customerScope)) {
        return { triggered: false, reason: "Customer scope did not match" };
      }
      const multiple = Math.max(1, Math.floor(cfg.multipleOf || 1));
      const matchingLines = getMatchingLines(lines, cfg.productFilter);
      if (matchingLines.length === 0) {
        return { triggered: false, reason: "No matching products in cart" };
      }

      for (const line of matchingLines) {
        const qty = line.quantity ?? 0;
        if (typeof cfg.minQuantity === "number" && qty < cfg.minQuantity) {
          return {
            triggered: true,
            reason: `Line SKU ${line.merchandise?.sku ?? line.id} qty (${qty}) is below minimum (${cfg.minQuantity})`,
          };
        }
        if (qty % multiple !== 0) {
          return {
            triggered: true,
            reason: `Line SKU ${line.merchandise?.sku ?? line.id} qty (${qty}) is not a multiple of ${multiple}`,
          };
        }
      }
      return { triggered: false, reason: `All matching items are multiples of ${multiple}` };
    }

    default:
      return { triggered: false, reason: "Unknown rule type" };
  }
}

export function parseMetafieldRules(rawJson: string | null | undefined): ValidationRule[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson) as MetafieldPayload | ValidationRule[];
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.rules)) return parsed.rules;
    return [];
  } catch {
    return [];
  }
}

export function serializeRulesForMetafield(rules: ValidationRule[]): string {
  const activeSorted = rules
    .filter((r) => r.enabled)
    .sort((a, b) => a.priority - b.priority);
  const payload: MetafieldPayload = {
    version: 1,
    rules: activeSorted,
  };
  return JSON.stringify(payload);
}

/**
 * Pure Shopify Function entry evaluation.
 */
export function evaluateCheckoutRules(
  input: CartValidationInput,
  overrideRules?: ValidationRule[]
): FunctionRunResult {
  const rules = overrideRules ?? parseMetafieldRules(input.validation?.metafield?.value);
  const sorted = [...rules].sort((a, b) => a.priority - b.priority);

  const errors: FunctionValidationError[] = [];
  for (const rule of sorted) {
    const outcome = evaluateRule(rule, input);
    if (outcome.triggered) {
      errors.push({
        localizedMessage: rule.errorMsg,
        target: rule.target || "cart",
      });
    }
  }

  return { errors };
}

/**
 * Detailed simulation for the Admin UI Rule Simulator.
 */
export function simulateCheckoutRules(
  input: CartValidationInput,
  rules: ValidationRule[]
): SimulationResult {
  const sorted = [...rules].sort((a, b) => a.priority - b.priority);
  const errors: FunctionValidationError[] = [];
  const traces: SimulationTrace[] = [];

  for (const rule of sorted) {
    const outcome = evaluateRule(rule, input);
    traces.push({
      ruleId: rule.id,
      ruleName: rule.name,
      ruleType: rule.type,
      triggered: outcome.triggered,
      reason: outcome.reason,
      errorMessage: outcome.triggered ? rule.errorMsg : undefined,
    });

    if (outcome.triggered) {
      errors.push({
        localizedMessage: rule.errorMsg,
        target: rule.target || "cart",
      });
    }
  }

  return {
    blocked: errors.length > 0,
    errors,
    traces,
  };
}
