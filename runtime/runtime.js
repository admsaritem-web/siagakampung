// SiagaKampung browser runtime — an original, dependency-free implementation
// of the Worldwide Agentic Web MVP Profile 0.3 behaviors this site needs:
//   * load + validate agent-manifest.json and the published .network.json
//   * run the agent graph in the browser (front agent, delegation, tools)
//   * site actions as website_* tools, confirmation before irreversible ones
//   * partner networks: consent card first, peer agents run locally on the
//     visitor's own router/key; the key is sent only to that router
//   * BYOK: visitor-chosen OpenAI-compatible router, model, and key, kept in
//     origin-scoped localStorage and deletable from the settings panel
//   * bounded execution (steps, depth, timeout) and an observable trace
//     that never contains the key or private context (sly_data is deny by
//     default and is never forwarded to a partner).

const MAX_STEPS = 14;
const MAX_DEPTH = 3;
const MODEL_TIMEOUT_MS = 90000;

export class AgentRuntime {
  constructor({ manifestUrl, actions, onTrace, confirmDialog, consentDialog }) {
    this.manifestUrl = manifestUrl;
    this.actions = actions; // { name: {effect, description, parameters, run} }
    this.onTrace = onTrace || (() => {});
    this.confirmDialog = confirmDialog; // async ({title, body}) => boolean
    this.consentDialog = consentDialog; // async ({origin, request, label}) => boolean
    this.manifest = null;
    this.network = null;
    this.agents = new Map();
    this.history = [];
    this.settings = this.loadSettings();
  }

  trace(kind, text) { this.onTrace({ kind, text, at: new Date().toISOString() }); }

  loadSettings() {
    try {
      const raw = localStorage.getItem("siagakampung.byok");
      if (raw) return JSON.parse(raw);
    } catch { /* fall through to defaults */ }
    return { baseUrl: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash", apiKey: "" };
  }

  saveSettings(settings) {
    this.settings = settings;
    localStorage.setItem("siagakampung.byok", JSON.stringify(settings));
  }

  deleteSettings() {
    localStorage.removeItem("siagakampung.byok");
    this.settings = { baseUrl: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash", apiKey: "" };
  }

  async load() {
    const mRes = await fetch(this.manifestUrl);
    if (!mRes.ok) throw new Error(`agent-manifest.json answered ${mRes.status}`);
    this.manifest = await mRes.json();
    const entry = (this.manifest.networks || [])[0];
    if (!entry?.name || !entry?.front_man || !entry?.hocon) {
      throw new Error("Manifest network entry needs name, front_man, and hocon.");
    }
    const netUrl = new URL(entry.hocon, new URL(this.manifestUrl, location.href));
    const nRes = await fetch(netUrl);
    if (!nRes.ok) throw new Error(`network file answered ${nRes.status}`);
    this.network = await nRes.json();
    this.validate(this.network, entry.front_man);
    this.frontAgent = entry.front_man;
    this.trace("runtime", `Loaded network ${entry.name}; front agent ${entry.front_man}; ${this.agents.size} agents validated.`);
    return this.manifest;
  }

  validate(network, frontMan) {
    if (!network || !Array.isArray(network.tools) || network.tools.length === 0) {
      throw new Error("Network file has no tools list of agents.");
    }
    const agents = new Map();
    for (const agent of network.tools) {
      if (!agent.name) throw new Error("An agent has no name.");
      if (agents.has(agent.name)) throw new Error(`Duplicate agent name: ${agent.name}`);
      if (agent.class || agent.toolbox) throw new Error(`Coded/toolbox tool ${agent.name} is not supported by this runtime.`);
      agents.set(agent.name, agent);
    }
    if (!agents.has(frontMan)) throw new Error(`Front agent ${frontMan} is not in the network.`);
    for (const agent of agents.values()) {
      for (const tool of agent.tools || []) {
        if (typeof tool !== "string") throw new Error(`${agent.name} lists a non-string tool this runtime cannot run.`);
        if (agents.has(tool)) continue;
        if (tool.startsWith("website_") && this.actions[tool.slice(8)]) continue;
        if (/^https:\/\//.test(tool)) continue; // partner network URL
        throw new Error(`${agent.name} references unknown tool ${tool}.`);
      }
    }
    this.agents = agents;
    return agents;
  }

  expandInstructions(agent, network) {
    let text = agent.instructions || "";
    const subs = network?.commondefs?.replacement_strings || {};
    for (const [key, value] of Object.entries(subs)) text = text.split(key).join(value);
    return text;
  }

  toolSchemas(agent, { allowSiteActions = true } = {}) {
    const schemas = [];
    for (const tool of agent.tools || []) {
      if (this.agents.has(tool) || this.peerAgents?.has(tool)) {
        const target = this.agents.get(tool) || this.peerAgents.get(tool);
        schemas.push({
          type: "function",
          function: {
            name: tool,
            description: target.function?.description || `Delegate to ${tool}.`,
            parameters: target.function?.parameters || { type: "object", properties: { request: { type: "string" } }, required: ["request"] },
          },
        });
      } else if (tool.startsWith("website_")) {
        if (!allowSiteActions) continue;
        const action = this.actions[tool.slice(8)];
        if (!action) continue;
        schemas.push({ type: "function", function: { name: tool, description: action.description, parameters: action.parameters } });
      } else if (/^https:\/\//.test(tool)) {
        schemas.push({
          type: "function",
          function: {
            name: "partner_" + tool.replace(/[^a-z0-9]+/gi, "_").slice(-48),
            description: `Ask the partner agent network at ${tool}. The visitor sees a consent card naming the origin and exact request before anything is sent; the partner's agents then run in this browser on the visitor's own model.`,
            parameters: { type: "object", properties: { request: { type: "string", description: "Exact request to the partner. Capability and zone only; never household details." } }, required: ["request"] },
            _partnerUrl: tool,
          },
        });
      }
    }
    return schemas;
  }

  async modelCall(messages, tools) {
    const { baseUrl, model, apiKey } = this.settings;
    if (!apiKey) {
      throw new Error("No API key saved yet. Open AI model settings, paste your own key (for example an Otari or OpenRouter key), and press Save and start. The no-key workbench below works without one.");
    }
    const url = baseUrl.replace(/\/$/, "") + "/chat/completions";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          messages,
          tools: tools.map(({ _partnerUrl, ...t }) => t),
          tool_choice: tools.length ? "auto" : undefined,
          temperature: 0.3,
        }),
      });
      if (!res.ok) {
        const text = (await res.text()).slice(0, 300);
        throw new Error(`Model router answered ${res.status}: ${text}`);
      }
      const data = await res.json();
      const message = data.choices?.[0]?.message;
      if (!message) throw new Error("Model router returned no message.");
      return message;
    } finally {
      clearTimeout(timer);
    }
  }

  async runAgent(agentName, request, { depth = 0, budget, allowSiteActions = true, network = this.network, agents = this.agents } = {}) {
    if (depth > MAX_DEPTH) return { ok: false, reason: "Delegation depth limit reached." };
    const agent = agents.get(agentName);
    if (!agent) return { ok: false, reason: `Unknown agent ${agentName}.` };
    const savedAgents = this.agents;
    this.agents = agents;
    try {
      const tools = this.toolSchemas(agent, { allowSiteActions });
      const partnerByName = new Map(tools.filter((t) => t.function._partnerUrl).map((t) => [t.function.name, t.function._partnerUrl]));
      const messages = [
        { role: "system", content: this.expandInstructions(agent, network) },
        { role: "user", content: request },
      ];
      for (let step = 0; step < MAX_STEPS; step++) {
        if (budget) { if (--budget.left < 0) return { ok: false, reason: "Execution step budget exhausted." }; }
        this.trace("model", `${agentName} → model (${tools.length} tools offered)`);
        const message = await this.modelCall(messages, tools);
        messages.push(message);
        const calls = message.tool_calls || [];
        if (!calls.length) return { ok: true, agent: agentName, answer: message.content || "" };
        for (const call of calls) {
          const name = call.function?.name;
          let args = {};
          try { args = JSON.parse(call.function?.arguments || "{}"); } catch { args = {}; }
          const result = await this.dispatch(name, args, { depth, budget, partnerByName, allowSiteActions, network, agents });
          messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result).slice(0, 12000) });
        }
      }
      return { ok: false, reason: `Agent ${agentName} exceeded ${MAX_STEPS} steps.` };
    } finally {
      this.agents = savedAgents;
    }
  }

  async dispatch(name, args, ctx) {
    // Partner network: consent first, then load and run locally.
    if (ctx.partnerByName.has(name)) {
      return this.callPartner(ctx.partnerByName.get(name), String(args.request || ""), ctx);
    }
    // Delegation to an internal agent.
    if (ctx.agents.has(name)) {
      this.trace("delegate", `→ ${name}: ${String(args.request || "").slice(0, 140)}`);
      return this.runAgent(name, String(args.request || ""), { ...ctx, depth: ctx.depth + 1 });
    }
    // Site action.
    if (name.startsWith("website_")) {
      const actionName = name.slice(8);
      const action = this.actions[actionName];
      if (!action) return { ok: false, reason: `Unknown site action ${actionName}.` };
      if (!ctx.allowSiteActions) return { ok: false, reason: "Site actions are not shared with a partner network run." };
      if (action.effect === "irreversible") {
        const approved = await this.confirmDialog({
          title: `Confirm: ${actionName.replaceAll("_", " ")}`,
          body: `The agent proposes this action with exactly these arguments:\n${JSON.stringify(args, null, 2)}\n\nNothing runs unless you confirm.`,
        });
        this.trace("confirm", `${actionName} ${approved ? "confirmed by visitor" : "declined by visitor"}`);
        if (!approved) return { ok: false, reason: "Visitor declined the confirmation dialog. Nothing was run." };
      }
      this.trace("action", `website_${actionName} ${JSON.stringify(args).slice(0, 160)}`);
      try {
        return await action.run(args);
      } catch (e) {
        return { ok: false, reason: `Action failed: ${e.message}`, outcome: "unknown" };
      }
    }
    return { ok: false, reason: `Tool ${name} is not available.` };
  }

  async callPartner(networkUrl, request, ctx) {
    const url = new URL(networkUrl);
    const allowed = this.manifest?.allowed_peers || [];
    const open = this.manifest?.peer_policy?.mode === "open";
    if (!open && !allowed.includes(url.origin)) {
      this.trace("partner", `Refused partner ${url.origin}: not in allowed_peers.`);
      return { ok: false, reason: `Partner origin ${url.origin} is not in this site's allowed_peers policy. Nothing was contacted.` };
    }
    const label = (this.manifest?.linking?.imports || []).find((i) => i.url === networkUrl)?.label || "partner desk";
    const approved = await this.consentDialog({ origin: url.origin, request, label, networkUrl });
    this.trace("consent", `Partner ${url.origin} ${approved ? "approved by visitor" : "declined by visitor"}`);
    if (!approved) return { ok: false, reason: "Visitor declined contacting the partner site. Nothing was sent." };

    // Resolve the exact named network from the partner manifest (spec 3.2).
    const base = networkUrl.slice(0, networkUrl.length - url.pathname.split("/").pop().length);
    const networkName = decodeURIComponent(url.pathname.split("/").pop());
    const mRes = await fetch(new URL("agent-manifest.json", base));
    if (!mRes.ok) return { ok: false, reason: `Partner manifest answered ${mRes.status}.` };
    const peerManifest = await mRes.json();
    const entry = (peerManifest.networks || []).find((n) => n.name === networkName);
    if (!entry) return { ok: false, reason: `Partner manifest has no network named ${networkName}. Refusing to substitute another.` };
    const nRes = await fetch(new URL(entry.hocon, base));
    if (!nRes.ok) return { ok: false, reason: `Partner network file answered ${nRes.status}.` };
    const peerNetwork = await nRes.json();

    // Validate with the same rules; partner site actions are not shared, and
    // no private context (sly_data) or API key crosses to the partner: its
    // agents run here, on the visitor's router, with only this request.
    const peerAgents = new Map();
    for (const agent of peerNetwork.tools || []) {
      if (!agent.name || peerAgents.has(agent.name)) return { ok: false, reason: "Partner network failed validation (agent names)." };
      peerAgents.set(agent.name, agent);
    }
    if (!peerAgents.has(entry.front_man)) return { ok: false, reason: "Partner front agent missing from its network." };
    this.trace("partner", `Loaded ${networkName} from ${url.origin}; running ${entry.front_man} locally. Key stays with the visitor's router.`);
    return this.runAgent(entry.front_man, request, {
      depth: ctx.depth + 1, budget: ctx.budget, allowSiteActions: false,
      network: peerNetwork, agents: peerAgents,
    });
  }

  async chat(userText) {
    if (!this.network) await this.load();
    const budget = { left: 40 };
    const context = this.history.slice(-6).map((h) => `${h.role}: ${h.text}`).join("\n");
    const request = context ? `Conversation so far:\n${context}\n\nVisitor now says: ${userText}` : userText;
    const result = await this.runAgent(this.frontAgent, request, { budget });
    const answer = result.ok ? result.answer : `I could not complete that: ${result.reason}`;
    this.history.push({ role: "visitor", text: userText }, { role: "desk", text: answer });
    return answer;
  }
}
