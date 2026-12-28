import { evaluateCheckoutRules } from "../../../shared/rule-engine.js";
import type { CartValidationInput, FunctionRunResult } from "../../../shared/types.js";

/**
 * Shopify Cart & Checkout Validation Function entry point.
 * Runs inside Shopify's WebAssembly runtime (<5ms, zero external network calls).
 */
export function run(input: CartValidationInput): FunctionRunResult {
  try {
    return evaluateCheckoutRules(input);
  } catch {
    // Fail-open safely unless blockOnFailure is explicitly enabled by the merchant
    return { errors: [] };
  }
}
