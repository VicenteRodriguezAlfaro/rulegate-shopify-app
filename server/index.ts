import "dotenv/config";
import { createApp } from "./app.js";

const PORT = Number.parseInt(process.env.PORT || "3000", 10);
const app = createApp();

app.listen(PORT, () => {
  console.log(`[RuleGate] Server running on http://localhost:${PORT}`);
  console.log(`[RuleGate] Mode: ${process.env.DEMO_MODE === "true" ? "DEMO (local preview)" : "SHOPIFY"}`);
});
