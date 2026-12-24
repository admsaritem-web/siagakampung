import { AgentRuntime } from "./runtime/runtime.js";
import { ACTIONS, checkHazards, buildReadinessPlan, matchMutualAid } from "./site-actions.js";

const $ = (id) => document.getElementById(id);
const traceEl = $("trace");
const logEl = $("chat-log");

function addTrace({ kind, text }) {
  const li = document.createElement("li");
  li.textContent = `${kind}: ${text}`;
  traceEl.appendChild(li);
}

function dialogPromise(dialog, yesId, noId, fill) {
  return new Promise((resolve) => {
    fill();
    const yes = $(yesId), no = $(noId);
    const done = (value) => { dialog.close(); yes.onclick = no.onclick = null; resolve(value); };
    yes.onclick = () => done(true);
    no.onclick = () => done(false);
    dialog.addEventListener("cancel", () => done(false), { once: true });
    dialog.showModal();
  });
}

const runtime = new AgentRuntime({
  manifestUrl: "agent-manifest.json",
  actions: ACTIONS,
  onTrace: addTrace,
  confirmDialog: ({ title, body }) => dialogPromise($("confirm-dialog"), "confirm-yes", "confirm-no", () => {
    $("confirm-title").textContent = title;
    $("confirm-body").textContent = body;
  }),
  consentDialog: ({ origin, request, label }) => dialogPromise($("consent-dialog"), "consent-yes", "consent-no", () => {
    $("consent-body").textContent = `The desk wants to ask the ${label} at ${origin}. This exact request would be sent:`;
    $("consent-request").textContent = request;
  }),
});

// Settings (BYOK)
const PROVIDERS = {
  otari: { baseUrl: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  custom: { baseUrl: "", model: "" },
};
function fillSettings() {
  $("base-url").value = runtime.settings.baseUrl;
  $("model").value = runtime.settings.model;
  $("api-key").value = runtime.settings.apiKey;
  $("key-status").textContent = runtime.settings.apiKey ? "Key saved in this browser." : "No key saved yet.";
}
$("provider").addEventListener("change", (e) => {
  const p = PROVIDERS[e.target.value];
  if (p.baseUrl) $("base-url").value = p.baseUrl;
  if (p.model) $("model").value = p.model;
});
$("save-key").addEventListener("click", () => {
  runtime.saveSettings({
    baseUrl: $("base-url").value.trim(),
    model: $("model").value.trim(),
    apiKey: $("api-key").value.trim(),
  });
  fillSettings();
  addTrace({ kind: "settings", text: `Router ${runtime.settings.baseUrl}, model ${runtime.settings.model}. Key stored only in this browser.` });
});
$("delete-key").addEventListener("click", () => { runtime.deleteSettings(); fillSettings(); });
fillSettings();

// Chat
function addMessage(role, text) {
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.textContent = text;
  logEl.appendChild(div);
  div.scrollIntoView({ behavior: "smooth", block: "nearest" });
  return div;
}
addMessage("desk", "Halo, saya meja siaga kampung. Ask me about rain and earthquakes, a household readiness plan, or finding a boat, generator, medicine fridge, or shelter space through the posko. (Demo resource registry; hazard data is live.)");

let busy = false;
async function send(text) {
  const message = (text ?? $("chat-input").value).trim();
  if (!message || busy) return;
  busy = true;
  $("chat-input").value = "";
  addMessage("visitor", message);
  const waiting = addMessage("desk", "Working… agents are running in your browser.");
  try {
    const answer = await runtime.chat(message);
    waiting.textContent = answer;
  } catch (e) {
    waiting.className = "msg error";
    waiting.textContent = e.message;
    if (/No API key/.test(e.message)) $("settings").open = true;
  } finally {
    busy = false;
  }
}
$("chat-send").addEventListener("click", () => send());
$("chat-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
});

// Sample questions come from the published manifest, so the page and the
// network file can never drift apart.
runtime.load().then((manifest) => {
  for (const q of manifest.networks[0].sample_queries || []) {
    const b = document.createElement("button");
    b.textContent = q;
    b.addEventListener("click", () => send(q));
    $("samples").appendChild(b);
  }
}).catch((e) => addTrace({ kind: "runtime", text: `Manifest load failed: ${e.message}` }));

// No-key workbench: same actions, driven directly.
function show(id, value) { $(id).textContent = JSON.stringify(value, null, 2); }
$("hazard-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("hazard-out").textContent = "Fetching live data…";
  show("hazard-out", await checkHazards({ city: $("hazard-city").value }));
});
$("plan-form").addEventListener("submit", (e) => {
  e.preventDefault();
  show("plan-out", buildReadinessPlan({
    people: $("plan-people").value, elderly: $("plan-elderly").value,
    past_flood_cm: $("plan-flood").value, floor: $("plan-floor").value,
    infant: $("plan-infant").checked, cold_medicine: $("plan-cold").checked,
    checklist: { water: true, torch: true },
  }));
});
$("aid-form").addEventListener("submit", (e) => {
  e.preventDefault();
  show("aid-out", matchMutualAid({ need: $("aid-need").value, zone: $("aid-zone").value }));
});
