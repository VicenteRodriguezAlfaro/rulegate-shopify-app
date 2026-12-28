import React, { useState } from "react";
import { Play, ShieldAlert, CheckCircle2 } from "lucide-react";
import type { CartValidationInput, SimulationResult } from "../../shared/types";
import { api } from "../api";

export function SimulatorPanel() {
  const [address1, setAddress1] = useState("P.O. Box 4512");
  const [city, setCity] = useState("Austin");
  const [provinceCode, setProvinceCode] = useState("TX");
  const [countryCode, setCountryCode] = useState("US");
  const [zip, setZip] = useState("78701");
  const [subtotal, setSubtotal] = useState("140.00");
  const [sku, setSku] = useState("BATT-LITHIUM-01");
  const [tags, setTags] = useState("hazmat, lithium-battery");
  const [quantity, setQuantity] = useState("2");
  const [isB2b, setIsB2b] = useState(false);

  const [result, setResult] = useState<SimulationResult | null>(null);
  const [running, setRunning] = useState(false);

  function loadPreset(preset: "pobox" | "hazmat_hi" | "b2b_low" | "clean") {
    if (preset === "pobox") {
      setAddress1("PO Box 998");
      setCity("Denver");
      setProvinceCode("CO");
      setCountryCode("US");
      setZip("80202");
      setSubtotal("95.00");
      setSku("STD-TEE-01");
      setTags("apparel");
      setQuantity("1");
      setIsB2b(false);
    } else if (preset === "hazmat_hi") {
      setAddress1("400 Ala Moana Blvd");
      setCity("Honolulu");
      setProvinceCode("HI");
      setCountryCode("US");
      setZip("96813");
      setSubtotal("210.00");
      setSku("BATT-LITHIUM-01");
      setTags("hazmat, lithium-battery");
      setQuantity("1");
      setIsB2b(false);
    } else if (preset === "b2b_low") {
      setAddress1("1200 Industrial Pkwy");
      setCity("Chicago");
      setProvinceCode("IL");
      setCountryCode("US");
      setZip("60607");
      setSubtotal("180.00");
      setSku("WHOLESALE-PACK");
      setTags("wholesale");
      setQuantity("4");
      setIsB2b(true);
    } else {
      setAddress1("742 Evergreen Terrace");
      setCity("Austin");
      setProvinceCode("TX");
      setCountryCode("US");
      setZip("78701");
      setSubtotal("320.00");
      setSku("STD-LAMP-02");
      setTags("home");
      setQuantity("6");
      setIsB2b(false);
    }
  }

  async function runSimulation(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    const input: CartValidationInput = {
      cart: {
        buyerIdentity: {
          isAuthenticated: true,
          purchasingCompany: isB2b
            ? { company: { id: "gid://shopify/Company/1", name: "Acme Wholesale LLC" } }
            : null,
        },
        cost: {
          subtotalAmount: { amount: subtotal || "0", currencyCode: "USD" },
        },
        lines: [
          {
            id: "gid://shopify/CartLine/1",
            quantity: Number(quantity) || 1,
            merchandise: {
              __typename: "ProductVariant",
              sku,
              product: {
                id: "gid://shopify/Product/1",
                tags: tags
                  .split(",")
                  .map((t) => t.trim())
                  .filter(Boolean),
              },
            },
          },
        ],
        deliveryGroups: [
          {
            deliveryAddress: {
              address1,
              city,
              provinceCode,
              countryCode,
              zip,
            },
          },
        ],
      },
      buyerJourney: { step: "CHECKOUT_COMPLETION" },
    };

    try {
      const res = await api.simulate(input);
      setResult(res);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="grid-2">
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Test Cart & Shipping Address</h3>
        <p className="muted" style={{ marginTop: -8 }}>
          Runs the exact same engine used by the Shopify Checkout Validation Function.
        </p>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
          <button type="button" className="btn" onClick={() => loadPreset("pobox")}>
            Preset: PO Box
          </button>
          <button type="button" className="btn" onClick={() => loadPreset("hazmat_hi")}>
            Preset: Hazmat to HI
          </button>
          <button type="button" className="btn" onClick={() => loadPreset("b2b_low")}>
            Preset: B2B Under $250
          </button>
          <button type="button" className="btn" onClick={() => loadPreset("clean")}>
            Preset: Clean Order
          </button>
        </div>

        <form onSubmit={runSimulation}>
          <div className="field">
            <label>Street Address (address1)</label>
            <input value={address1} onChange={(e) => setAddress1(e.target.value)} />
          </div>
          <div className="grid-2">
            <div className="field">
              <label>City</label>
              <input value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
            <div className="field">
              <label>State / Province Code</label>
              <input value={provinceCode} onChange={(e) => setProvinceCode(e.target.value)} />
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Country Code</label>
              <input value={countryCode} onChange={(e) => setCountryCode(e.target.value)} />
            </div>
            <div className="field">
              <label>ZIP / Postal Code</label>
              <input value={zip} onChange={(e) => setZip(e.target.value)} />
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Cart Subtotal ($)</label>
              <input value={subtotal} onChange={(e) => setSubtotal(e.target.value)} />
            </div>
            <div className="field">
              <label>Item Quantity</label>
              <input type="number" min={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label>SKU</label>
              <input value={sku} onChange={(e) => setSku(e.target.value)} />
            </div>
            <div className="field">
              <label>Product Tags (comma separated)</label>
              <input value={tags} onChange={(e) => setTags(e.target.value)} />
            </div>
          </div>
          <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 14 }}>
            <input type="checkbox" checked={isB2b} onChange={(e) => setIsB2b(e.target.checked)} />
            Simulate as Shopify B2B Company Buyer
          </label>
          <button type="submit" className="btn btn-primary" disabled={running}>
            <Play size={16} />
            {running ? "Evaluating..." : "Run Checkout Validation"}
          </button>
        </form>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Simulation Result</h3>
        {!result ? (
          <p className="muted">Click "Run Checkout Validation" to test your active rules.</p>
        ) : (
          <div>
            <div className={`banner ${result.blocked ? "banner-error" : "banner-success"}`}>
              <span style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
                {result.blocked ? <ShieldAlert size={18} /> : <CheckCircle2 size={18} />}
                {result.blocked
                  ? `CHECKOUT BLOCKED (${result.errors.length} error${result.errors.length > 1 ? "s" : ""})`
                  : "CHECKOUT ALLOWED — All active rules passed"}
              </span>
            </div>

            {result.errors.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <strong style={{ fontSize: 13 }}>Errors shown to buyer at Checkout:</strong>
                {result.errors.map((err, i) => (
                  <div
                    key={i}
                    style={{
                      marginTop: 8,
                      padding: 10,
                      borderRadius: 8,
                      background: "#fff4f4",
                      border: "1px solid #f5c2c0",
                      fontSize: 13,
                    }}
                  >
                    <div>{err.localizedMessage}</div>
                    <div className="muted">Target: {err.target}</div>
                  </div>
                ))}
              </div>
            )}

            <strong style={{ fontSize: 13 }}>Rule-by-Rule Evaluation Trace:</strong>
            <div style={{ marginTop: 8 }}>
              {result.traces.map((t) => (
                <div
                  key={t.ruleId}
                  style={{
                    padding: "10px 0",
                    borderBottom: "1px solid #eee",
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{t.ruleName}</div>
                    <div className="muted">{t.reason}</div>
                  </div>
                  <span className={`badge ${t.triggered ? "badge-red" : "badge-green"}`}>
                    {t.triggered ? "Blocked" : "Passed"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
