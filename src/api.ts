import type {
  CartValidationInput,
  PlanDefinition,
  PlanKey,
  SimulationResult,
  ValidationRule,
} from "../shared/types";
import type { RuleTemplate } from "../shared/templates";

export interface DashboardData {
  shop: {
    shopDomain: string;
    plan: PlanKey;
    validationId: string | null;
    blockOnFailure: boolean;
    mode: "shopify" | "demo";
  };
  plan: PlanDefinition;
  plans: PlanDefinition[];
  rules: ValidationRule[];
  templates: RuleTemplate[];
}

function getShopHeader(): Record<string, string> {
  const params = new URLSearchParams(window.location.search);
  const shop = params.get("shop");
  return shop ? { "X-Shop-Domain": shop } : {};
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...getShopHeader(), ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getDashboard: () => request<DashboardData>("/api/dashboard"),
  createRule: (payload: Omit<ValidationRule, "id">) =>
    request<{ rule: ValidationRule; sync: { payloadBytes: number; activeRuleCount: number } }>(
      "/api/rules",
      { method: "POST", body: JSON.stringify(payload) }
    ),
  updateRule: (id: string, payload: Partial<Omit<ValidationRule, "id">>) =>
    request<{ rule: ValidationRule }>(`/api/rules/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteRule: (id: string) => request<{ deleted: boolean }>(`/api/rules/${id}`, { method: "DELETE" }),
  installTemplate: (key: string) =>
    request<{ rule: ValidationRule }>(`/api/rules/from-template/${key}`, { method: "POST" }),
  parseZips: (text: string) =>
    request<{ zips: string[]; count: number }>("/api/tools/parse-zips", {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  simulate: (cartInput: CartValidationInput) =>
    request<SimulationResult>("/api/simulate", {
      method: "POST",
      body: JSON.stringify(cartInput),
    }),
  subscribe: (plan: PlanKey) =>
    request<{ activated: boolean; confirmationUrl?: string; plan: PlanKey }>(
      "/api/billing/subscribe",
      { method: "POST", body: JSON.stringify({ plan }) }
    ),
};
