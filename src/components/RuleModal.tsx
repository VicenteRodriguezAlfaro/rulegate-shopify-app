import React, { useState } from "react";
import type {
  CasePackConfig,
  CustomerScope,
  GeoRestrictionConfig,
  PoBoxConfig,
  ProductFilter,
  QuantityLimitConfig,
  RuleConfig,
  RuleType,
  SubtotalLimitConfig,
  ValidationRule,
} from "../../shared/types";
import { api } from "../api";

interface RuleModalProps {
  initial?: ValidationRule | null;
  allowCsvImport: boolean;
  onClose: () => void;
  onSaved: () => void;
}

const DEFAULT_MESSAGES: Record<RuleType, string> = {
  PO_BOX: "We cannot ship to PO Boxes. Please enter a physical street address.",
  GEO_RESTRICTION: "One or more items in your cart cannot be shipped to this location.",
  SUBTOTAL_LIMIT: "Your cart subtotal does not meet the required order limit.",
  QUANTITY_LIMIT: "Your cart quantity exceeds or falls below the allowed limit.",
  CASE_PACK: "Selected items must be ordered in full case-pack multiples.",
};

export function RuleModal({ initial, allowCsvImport, onClose, onSaved }: RuleModalProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [type, setType] = useState<RuleType>(initial?.type ?? "PO_BOX");
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [priority, setPriority] = useState(initial?.priority ?? 10);
  const [errorMsg, setErrorMsg] = useState(initial?.errorMsg ?? DEFAULT_MESSAGES.PO_BOX);
  const [target, setTarget] = useState(initial?.target ?? "cart");

  const initCfg = (initial?.config ?? {}) as Record<string, unknown>;
  const initFilter = (initCfg.productFilter as ProductFilter | undefined) ?? {
    mode: "ALL_PRODUCTS",
  };

  const [customerScope, setCustomerScope] = useState<CustomerScope>(
    (initCfg.customerScope as CustomerScope) ?? "ALL"
  );
  const [filterMode, setFilterMode] = useState<ProductFilter["mode"]>(initFilter.mode);
  const [skusText, setSkusText] = useState((initFilter.skus ?? []).join(", "));
  const [tagsText, setTagsText] = useState((initFilter.tags ?? []).join(", "));

  // PO_BOX
  const [blockApo, setBlockApo] = useState(Boolean(initCfg.blockMilitaryApoFpo ?? true));
  const [exemptCountries, setExemptCountries] = useState(
    ((initCfg.exemptCountries as string[]) ?? []).join(", ")
  );

  // GEO
  const [geoAction, setGeoAction] = useState<"BLOCK" | "ALLOW_ONLY">(
    (initCfg.action as "BLOCK" | "ALLOW_ONLY") ?? "BLOCK"
  );
  const [countriesText, setCountriesText] = useState(
    ((initCfg.countries as string[]) ?? []).join(", ")
  );
  const [provincesText, setProvincesText] = useState(
    ((initCfg.provinces as string[]) ?? []).join(", ")
  );
  const [zipsText, setZipsText] = useState(((initCfg.zips as string[]) ?? []).join(", "));
  const [csvRaw, setCsvRaw] = useState("");

  // SUBTOTAL
  const [minAmount, setMinAmount] = useState(
    initCfg.minAmount !== undefined ? String(initCfg.minAmount) : ""
  );
  const [maxAmount, setMaxAmount] = useState(
    initCfg.maxAmount !== undefined ? String(initCfg.maxAmount) : ""
  );

  // QUANTITY
  const [qtyScope, setQtyScope] = useState<"CART_TOTAL" | "PER_LINE">(
    (initCfg.scope as "CART_TOTAL" | "PER_LINE") ?? "PER_LINE"
  );
  const [minQty, setMinQty] = useState(
    initCfg.minQuantity !== undefined ? String(initCfg.minQuantity) : ""
  );
  const [maxQty, setMaxQty] = useState(
    initCfg.maxQuantity !== undefined ? String(initCfg.maxQuantity) : ""
  );

  // CASE PACK
  const [multipleOf, setMultipleOf] = useState(
    initCfg.multipleOf !== undefined ? String(initCfg.multipleOf) : "6"
  );

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const parseList = (raw: string) =>
    raw
      .split(/[\r\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  async function handleImportCsv() {
    setErr(null);
    try {
      const res = await api.parseZips(csvRaw);
      const merged = Array.from(new Set([...parseList(zipsText), ...res.zips]));
      setZipsText(merged.join(", "));
      setCsvRaw("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "CSV parse failed");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErr(null);

    const productFilter: ProductFilter =
      filterMode === "MATCH_SKUS"
        ? { mode: "MATCH_SKUS", skus: parseList(skusText) }
        : filterMode === "MATCH_TAGS"
        ? { mode: "MATCH_TAGS", tags: parseList(tagsText) }
        : { mode: "ALL_PRODUCTS" };

    let config: RuleConfig;
    if (type === "PO_BOX") {
      config = {
        blockMilitaryApoFpo: blockApo,
        exemptCountries: parseList(exemptCountries),
        customerScope,
        productFilter,
      } satisfies PoBoxConfig;
    } else if (type === "GEO_RESTRICTION") {
      config = {
        action: geoAction,
        countries: parseList(countriesText),
        provinces: parseList(provincesText),
        zips: parseList(zipsText),
        customerScope,
        productFilter,
      } satisfies GeoRestrictionConfig;
    } else if (type === "SUBTOTAL_LIMIT") {
      config = {
        minAmount: minAmount !== "" ? Number(minAmount) : undefined,
        maxAmount: maxAmount !== "" ? Number(maxAmount) : undefined,
        customerScope,
        productFilter,
      } satisfies SubtotalLimitConfig;
    } else if (type === "QUANTITY_LIMIT") {
      config = {
        scope: qtyScope,
        minQuantity: minQty !== "" ? Number(minQty) : undefined,
        maxQuantity: maxQty !== "" ? Number(maxQty) : undefined,
        customerScope,
        productFilter,
      } satisfies QuantityLimitConfig;
    } else {
      config = {
        multipleOf: Math.max(1, Number(multipleOf) || 1),
        minQuantity: minQty !== "" ? Number(minQty) : undefined,
        customerScope,
        productFilter,
      } satisfies CasePackConfig;
    }

    try {
      const payload = { name, type, enabled, priority, config, errorMsg, target };
      if (initial) {
        await api.updateRule(initial.id, payload);
      } else {
        await api.createRule(payload);
      }
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to save rule");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h2 style={{ marginTop: 0 }}>{initial ? "Edit Checkout Rule" : "Create Checkout Rule"}</h2>
        {err && <div className="banner banner-error">{err}</div>}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label>Rule Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Block Hazmat to Alaska & Hawaii"
            />
          </div>

          <div className="grid-2">
            <div className="field">
              <label>Rule Type</label>
              <select
                value={type}
                onChange={(e) => {
                  const next = e.target.value as RuleType;
                  setType(next);
                  if (!initial) setErrorMsg(DEFAULT_MESSAGES[next]);
                }}
              >
                <option value="PO_BOX">PO Box / APO-FPO Blocker</option>
                <option value="GEO_RESTRICTION">Geographic Restriction (ZIP / State / Country)</option>
                <option value="SUBTOTAL_LIMIT">Subtotal Minimum / Maximum</option>
                <option value="QUANTITY_LIMIT">Quantity Limit (Cart or Per-SKU)</option>
                <option value="CASE_PACK">Wholesale Case-Pack Multiples</option>
              </select>
            </div>

            <div className="field">
              <label>Customer Segment</label>
              <select
                value={customerScope}
                onChange={(e) => setCustomerScope(e.target.value as CustomerScope)}
              >
                <option value="ALL">All Customers (D2C + B2B)</option>
                <option value="B2B_ONLY">B2B / Wholesale Companies Only</option>
                <option value="D2C_ONLY">D2C Retail Customers Only</option>
              </select>
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label>Product Scope</label>
              <select
                value={filterMode}
                onChange={(e) => setFilterMode(e.target.value as ProductFilter["mode"])}
              >
                <option value="ALL_PRODUCTS">Entire Cart (All Products)</option>
                <option value="MATCH_TAGS">Specific Product Tags</option>
                <option value="MATCH_SKUS">Specific SKUs</option>
              </select>
            </div>

            <div className="field">
              <label>Priority (lower runs first)</label>
              <input
                type="number"
                min={1}
                max={999}
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value))}
              />
            </div>
          </div>

          {filterMode === "MATCH_TAGS" && (
            <div className="field">
              <label>Product Tags (comma separated)</label>
              <input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="hazmat, lithium-battery, oversized"
              />
            </div>
          )}

          {filterMode === "MATCH_SKUS" && (
            <div className="field">
              <label>SKUs (comma separated)</label>
              <input
                value={skusText}
                onChange={(e) => setSkusText(e.target.value)}
                placeholder="BATT-100, CHEM-205"
              />
            </div>
          )}

          {type === "PO_BOX" && (
            <div className="card" style={{ background: "#f9fafb" }}>
              <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
                <input
                  type="checkbox"
                  checked={blockApo}
                  onChange={(e) => setBlockApo(e.target.checked)}
                />
                Also block military APO / FPO / DPO addresses
              </label>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Exempt Country Codes (optional, comma separated)</label>
                <input
                  value={exemptCountries}
                  onChange={(e) => setExemptCountries(e.target.value)}
                  placeholder="e.g. AU, NZ"
                />
              </div>
            </div>
          )}

          {type === "GEO_RESTRICTION" && (
            <div className="card" style={{ background: "#f9fafb" }}>
              <div className="field">
                <label>Action</label>
                <select
                  value={geoAction}
                  onChange={(e) => setGeoAction(e.target.value as "BLOCK" | "ALLOW_ONLY")}
                >
                  <option value="BLOCK">BLOCK matching locations</option>
                  <option value="ALLOW_ONLY">ALLOW ONLY matching locations</option>
                </select>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Country Codes (ISO-2)</label>
                  <input
                    value={countriesText}
                    onChange={(e) => setCountriesText(e.target.value)}
                    placeholder="US, CA"
                  />
                </div>
                <div className="field">
                  <label>State / Province Codes</label>
                  <input
                    value={provincesText}
                    onChange={(e) => setProvincesText(e.target.value)}
                    placeholder="AK, HI, PR"
                  />
                </div>
              </div>
              <div className="field">
                <label>ZIP / Postal Codes (exact, prefix 995*, or range 96701-96898)</label>
                <textarea
                  rows={2}
                  value={zipsText}
                  onChange={(e) => setZipsText(e.target.value)}
                  placeholder="995*, 96701-96898, 90210"
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>
                  Bulk / CSV ZIP Import {!allowCsvImport && <span className="badge badge-warn">Pro Plan</span>}
                </label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    style={{ flex: 1 }}
                    value={csvRaw}
                    onChange={(e) => setCsvRaw(e.target.value)}
                    placeholder="Paste CSV or newline ZIPs..."
                    disabled={!allowCsvImport}
                  />
                  <button
                    type="button"
                    className="btn"
                    disabled={!allowCsvImport || !csvRaw.trim()}
                    onClick={handleImportCsv}
                  >
                    Import ZIPs
                  </button>
                </div>
              </div>
            </div>
          )}

          {type === "SUBTOTAL_LIMIT" && (
            <div className="grid-2">
              <div className="field">
                <label>Minimum Subtotal ($)</label>
                <input
                  type="number"
                  step="0.01"
                  value={minAmount}
                  onChange={(e) => setMinAmount(e.target.value)}
                  placeholder="250"
                />
              </div>
              <div className="field">
                <label>Maximum Subtotal ($)</label>
                <input
                  type="number"
                  step="0.01"
                  value={maxAmount}
                  onChange={(e) => setMaxAmount(e.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>
          )}

          {type === "QUANTITY_LIMIT" && (
            <div className="card" style={{ background: "#f9fafb" }}>
              <div className="field">
                <label>Quantity Scope</label>
                <select
                  value={qtyScope}
                  onChange={(e) => setQtyScope(e.target.value as "CART_TOTAL" | "PER_LINE")}
                >
                  <option value="PER_LINE">Per Line Item / SKU</option>
                  <option value="CART_TOTAL">Total Units in Cart</option>
                </select>
              </div>
              <div className="grid-2">
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Min Quantity</label>
                  <input
                    type="number"
                    value={minQty}
                    onChange={(e) => setMinQty(e.target.value)}
                    placeholder="Optional"
                  />
                </div>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Max Quantity</label>
                  <input
                    type="number"
                    value={maxQty}
                    onChange={(e) => setMaxQty(e.target.value)}
                    placeholder="e.g. 2"
                  />
                </div>
              </div>
            </div>
          )}

          {type === "CASE_PACK" && (
            <div className="grid-2">
              <div className="field">
                <label>Must Order in Multiples Of</label>
                <input
                  type="number"
                  min={2}
                  value={multipleOf}
                  onChange={(e) => setMultipleOf(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Minimum Quantity (optional)</label>
                <input
                  type="number"
                  min={1}
                  value={minQty}
                  onChange={(e) => setMinQty(e.target.value)}
                  placeholder="e.g. 6"
                />
              </div>
            </div>
          )}

          <div className="field">
            <label>Checkout Error Message (shown to customer)</label>
            <textarea
              required
              rows={2}
              value={errorMsg}
              onChange={(e) => setErrorMsg(e.target.value)}
            />
          </div>

          <div className="grid-2">
            <div className="field">
              <label>Error Target Location</label>
              <select value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="cart">Top of Checkout (cart)</option>
                <option value="$.cart.deliveryGroups[0].deliveryAddress.address1">
                  Shipping Address Field
                </option>
              </select>
            </div>
            <div className="field" style={{ justifyContent: "center" }}>
              <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 18 }}>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                Rule Enabled immediately
              </label>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Syncing..." : initial ? "Save & Sync to Shopify" : "Create & Sync Rule"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
