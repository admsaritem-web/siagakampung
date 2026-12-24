# SiagaKampung — the neighborhood that answers before the water rises

An open agentic website for Indonesian kampung flood (banjir) and earthquake
(gempa) readiness, built for the Open Agentic Web Challenge
(MVP Profile 0.3). Open source, MIT.

In a kampung, readiness lives in people's heads: who has a boat, whose fridge
can keep insulin cold, which hall stays dry. SiagaKampung turns that into an
agent network any website can call — while names and phone numbers never
leave the neighborhood, because the system has no field for them.

## What it does

- **Live hazard check** — 72-hour rainfall forecast (Open-Meteo) and recent
  M4+ earthquakes within 500 km (USGS), fetched in the visitor's browser.
  The risk band is computed by deterministic code; the model only explains.
- **Household readiness plan** — people, elderly, infant, cold medicine,
  past flood depth in, computed quantities out: water litres for 3 days,
  meals, evacuation triggers, readiness score. Saving asks first
  (confirmation dialog with exact arguments) and stores only in the
  visitor's browser with a SHA-256 receipt.
- **Mutual-aid matching** — capability + RT zone only (boat in RT 02,
  generator in RT 04). Contact goes through the posko desk. The registry on
  this demo site is fictional and labelled as such everywhere.
- **Partner desk** — the coordinator can ask the Posko Tetangga partner
  network. A consent card names the origin and exact request before anything
  is sent; the partner's agents then run locally on the visitor's model.
  The visitor's key goes only to their chosen router.
- **No-key workbench** — the same site actions, driven directly, no model.

## Agent network

`siaga_kampung.network.json` — four agents:

| Agent | Tools |
|---|---|
| `siaga_coordinator` (front) | delegates to the three specialists, `website_get_neighborhood_state`, partner network URL |
| `hazard_scout` | `website_check_hazards` |
| `household_planner` | `website_build_readiness_plan`, `website_save_readiness_plan` (irreversible, confirmation first) |
| `mutual_aid_matcher` | `website_match_mutual_aid`, partner network URL |

Private context (`sly_data`) is deny-by-default: only `household_size` and
`zone` may pass downstream inside the network; nothing private passes to a
partner.

## Published artifacts

- `agent-manifest.json` — networks, BYOK router (Otari default), peer policy
  (`allowed_peers`, closed), actions
- `siaga_kampung.network.json` — resolved, data-only agent graph
- `links.json` — peer-network link map (`posko_tetangga`)
- `bridge/action-bridge.html` — read-only shared actions for other agent
  sites (`get_neighborhood_state`, `check_hazards`, `match_mutual_aid`,
  any caller origin; public data only)
- `runtime/runtime.js` — original dependency-free browser runtime
  (see `runtime/README.md`)

Call this network by its URL: the folder holding `agent-manifest.json`,
then `siaga_kampung`.

## Run it

Any static HTTPS host with CORS (`Access-Control-Allow-Origin: *`) on the
public JSON files. Locally:

```sh
python3 -m http.server 8080
# open http://127.0.0.1:8080/
```

Chat needs the visitor's own key (Otari, OpenRouter, OpenAI, or any
OpenAI-compatible router) in **⚙ AI model settings**. The workbench needs
no key. Tests: `node --test "tests/*.test.mjs"` (Node 22+).

## Honest limits

- Demo resource registry is fictional; a real deployment publishes the
  neighborhood's own capabilities the same way.
- Static hosting only; no server, no accounts, no dispatch. Emergencies:
  call 112, follow BMKG/BPBD. This desk never declares a place safe.
- The model provider must allow browser CORS requests.
- Agent instructions are public by design.
