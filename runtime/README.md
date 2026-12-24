# Browser runtime

`runtime.js` is an original, dependency-free implementation of the Worldwide
Agentic Web MVP Profile 0.3 behaviors this site needs. It is not a copy of
any reference runtime.

What it does:

- Loads `agent-manifest.json`, resolves the exact named network, fetches the
  published `.network.json`, and validates it before any model call:
  duplicate or missing agents, an invalid front agent, and unknown tool
  references are rejected.
- Runs the agent graph in the browser: the front agent delegates to internal
  agents, agents call `website_*` site actions, and every model request
  carries the published agent instructions (with `commondefs` substitutions
  expanded) to the visitor's chosen OpenAI-compatible router.
- BYOK: the visitor picks provider, router base URL, model, and key. The key
  is stored only in origin-scoped `localStorage`, is deletable from the
  settings panel, and is sent only as the `Authorization` header to that
  router — never to a partner site, never in a URL, prompt, or trace.
- Irreversible site actions (here: saving a plan) show a confirmation dialog
  with the exact arguments; declining runs nothing.
- Partner networks: the manifest's `allowed_peers` policy is checked first,
  then a consent card names the partner origin and the exact request. Only
  after approval does the runtime fetch the partner manifest, select the
  exact named network (never a substitute), validate it, and run its front
  agent locally on the visitor's router. Partner site actions are not
  shared into that run, and no private context (`sly_data`) is forwarded —
  deny by default.
- Bounded execution: at most 14 steps per agent, delegation depth 3, a
  40-step budget per visitor message, and a 90-second model timeout.
- Observable execution: the page trace lists agent, tool, consent, and
  confirmation events without secrets.
