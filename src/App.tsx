import { useEffect, useState } from "react";
import {
  ShieldCheck,
  Plus,
  Sparkles,
  PlayCircle,
  CreditCard,
  Trash2,
  Edit3,
  Power,
} from "lucide-react";
import { api, type DashboardData } from "./api";
import type { PlanKey, ValidationRule } from "../shared/types";
import { RuleModal } from "./components/RuleModal";
import { SimulatorPanel } from "./components/SimulatorPanel";

type Tab = "rules" | "templates" | "simulator" | "billing";

export default function App() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [tab, setTab] = useState<Tab>("rules");
  const [modalRule, setModalRule] = useState<ValidationRule | null | undefined>(undefined);
  const [toast, setToast] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  async function refresh() {
    try {
      const d = await api.getDashboard();
      setData(d);
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "Failed to load" });
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  function showToast(tone: "success" | "error", text: string) {
    setToast({ tone, text });
    setTimeout(() => setToast(null), 4000);
  }

  async function handleToggle(rule: ValidationRule) {
    try {
      await api.updateRule(rule.id, { enabled: !rule.enabled });
      showToast("success", `Rule "${rule.name}" ${rule.enabled ? "paused" : "activated"} & synced.`);
      refresh();
    } catch (e) {
      showToast("error", e instanceof Error ? e.message : "Toggle failed");
    }
  }

  async function handleDelete(rule: ValidationRule) {
    try {
      await api.deleteRule(rule.id);
      showToast("success", `Deleted "${rule.name}" & synced to Shopify.`);
      refresh();
    } catch (e) {
      showToast("error", e instanceof Error ? e.message : "Delete failed");
    }
  }

  async function handleInstallTemplate(key: string, title: string) {
    try {
      await api.installTemplate(key);
      showToast("success", `Installed template "${title}" & synced to Checkout.`);
      setTab("rules");
      refresh();
    } catch (e) {
      showToast("error", e instanceof Error ? e.message : "Template install failed");
    }
  }

  async function handleSubscribe(planKey: PlanKey) {
    try {
      const res = await api.subscribe(planKey);
      if (res.confirmationUrl) {
        window.open(res.confirmationUrl, "_top");
        return;
      }
      showToast("success", `Switched to ${planKey.toUpperCase()} plan.`);
      refresh();
    } catch (e) {
      showToast("error", e instanceof Error ? e.message : "Billing update failed");
    }
  }

  if (!data) {
    return <div className="container">Loading RuleGate...</div>;
  }

  const activeCount = data.rules.filter((r) => r.enabled).length;

  return (
    <div>
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">
            <ShieldCheck size={18} />
          </div>
          <span>RuleGate</span>
          <span className="badge badge-green">Shopify Functions</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="muted">{data.shop.shopDomain}</span>
          <span className="badge badge-gray">Plan: {data.plan.name}</span>
          <button className="btn btn-primary" onClick={() => setModalRule(null)}>
            <Plus size={16} /> New Rule
          </button>
        </div>
      </header>

      <main className="container">
        {data.shop.mode === "demo" && (
          <div className="banner banner-info">
            <span>
              <strong>Local Preview Mode:</strong> All rules, plan limits, and Checkout Function
              simulations run locally. Connect Shopify Partner credentials in <code>.env</code> to
              sync live to Shopify Checkout.
            </span>
          </div>
        )}

        {toast && (
          <div className={`banner ${toast.tone === "success" ? "banner-success" : "banner-error"}`}>
            {toast.text}
          </div>
        )}

        <div className="stats-grid">
          <div className="card" style={{ marginBottom: 0 }}>
            <div className="stat-label">Active Rules</div>
            <div className="stat-value">
              {activeCount}{" "}
              <span className="muted">
                / {data.plan.maxActiveRules < 0 ? "Unlimited" : data.plan.maxActiveRules}
              </span>
            </div>
          </div>
          <div className="card" style={{ marginBottom: 0 }}>
            <div className="stat-label">Execution Engine</div>
            <div className="stat-value" style={{ fontSize: 18, marginTop: 8 }}>
              WASM (&lt;5ms native)
            </div>
          </div>
          <div className="card" style={{ marginBottom: 0 }}>
            <div className="stat-label">Express Checkout</div>
            <div className="stat-value" style={{ fontSize: 18, marginTop: 8 }}>
              Shop Pay &amp; Apple Pay Protected
            </div>
          </div>
          <div className="card" style={{ marginBottom: 0 }}>
            <div className="stat-label">Current Plan</div>
            <div className="stat-value" style={{ fontSize: 18, marginTop: 8 }}>
              ${data.plan.priceUsd}/mo ({data.plan.name})
            </div>
          </div>
        </div>

        <nav className="tabs">
          <button
            className={`tab-btn ${tab === "rules" ? "active" : ""}`}
            onClick={() => setTab("rules")}
          >
            <ShieldCheck size={16} /> Checkout Rules ({data.rules.length})
          </button>
          <button
            className={`tab-btn ${tab === "templates" ? "active" : ""}`}
            onClick={() => setTab("templates")}
          >
            <Sparkles size={16} /> 1-Click Templates
          </button>
          <button
            className={`tab-btn ${tab === "simulator" ? "active" : ""}`}
            onClick={() => setTab("simulator")}
          >
            <PlayCircle size={16} /> Checkout Simulator
          </button>
          <button
            className={`tab-btn ${tab === "billing" ? "active" : ""}`}
            onClick={() => setTab("billing")}
          >
            <CreditCard size={16} /> Plans &amp; Billing
          </button>
        </nav>

        {tab === "rules" && (
          <div className="card">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 8,
              }}
            >
              <h3 style={{ margin: 0 }}>Your Checkout Validation Rules</h3>
              <button className="btn" onClick={() => setTab("templates")}>
                <Sparkles size={15} /> Browse Templates
              </button>
            </div>

            {data.rules.length === 0 ? (
              <p className="muted">
                No rules configured yet. Create a custom rule or install a 1-click template.
              </p>
            ) : (
              data.rules.map((rule) => (
                <div className="rule-row" key={rule.id}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong>{rule.name}</strong>
                      <span className={`badge ${rule.enabled ? "badge-green" : "badge-gray"}`}>
                        {rule.enabled ? "Active" : "Paused"}
                      </span>
                      <span className="badge badge-gray">{rule.type}</span>
                      <span className="muted">Priority #{rule.priority}</span>
                    </div>
                    <div className="muted" style={{ marginTop: 4 }}>
                      Message: "{rule.errorMsg}"
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                    <button className="btn" onClick={() => handleToggle(rule)}>
                      <Power size={14} /> {rule.enabled ? "Pause" : "Enable"}
                    </button>
                    <button className="btn" onClick={() => setModalRule(rule)}>
                      <Edit3 size={14} /> Edit
                    </button>
                    <button className="btn btn-danger" onClick={() => handleDelete(rule)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === "templates" && (
          <div className="grid-2">
            {data.templates.map((tpl) => (
              <div className="card" key={tpl.key} style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <strong>{tpl.title}</strong>
                  <span className="badge badge-gray">{tpl.category}</span>
                </div>
                <p className="muted" style={{ flex: 1 }}>
                  {tpl.description}
                </p>
                <div style={{ marginTop: 8 }}>
                  <button
                    className="btn btn-primary"
                    onClick={() => handleInstallTemplate(tpl.key, tpl.title)}
                  >
                    <Plus size={15} /> Activate in 1 Click
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === "simulator" && <SimulatorPanel />}

        {tab === "billing" && (
          <div className="grid-3">
            {data.plans.map((p) => {
              const isCurrent = p.key === data.shop.plan;
              return (
                <div
                  className="card"
                  key={p.key}
                  style={{
                    borderColor: isCurrent ? "var(--primary)" : undefined,
                    borderWidth: isCurrent ? 2 : 1,
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <strong>{p.name}</strong>
                    {isCurrent && <span className="badge badge-green">Current</span>}
                  </div>
                  <div style={{ fontSize: 28, fontWeight: 700, margin: "10px 0" }}>
                    ${p.priceUsd}
                    <span className="muted">/month</span>
                  </div>
                  <p className="muted" style={{ flex: 1 }}>
                    {p.description}
                  </p>
                  <ul className="muted" style={{ paddingLeft: 18, marginBottom: 16 }}>
                    <li>
                      {p.maxActiveRules < 0
                        ? "Unlimited active rules"
                        : `Up to ${p.maxActiveRules} active rule(s)`}
                    </li>
                    <li>{p.allowCsvImport ? "Bulk CSV ZIP code import" : "Manual ZIP entry"}</li>
                    <li>{p.trialDays > 0 ? `${p.trialDays}-day free trial` : "Free forever"}</li>
                  </ul>
                  <button
                    className={`btn ${isCurrent ? "" : "btn-primary"}`}
                    disabled={isCurrent}
                    onClick={() => handleSubscribe(p.key)}
                  >
                    {isCurrent ? "Active Plan" : `Switch to ${p.name}`}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {modalRule !== undefined && (
        <RuleModal
          initial={modalRule}
          allowCsvImport={data.plan.allowCsvImport}
          onClose={() => setModalRule(undefined)}
          onSaved={() => {
            setModalRule(undefined);
            showToast("success", "Rule saved and synced to Shopify Checkout Function.");
            refresh();
          }}
        />
      )}
    </div>
  );
}
