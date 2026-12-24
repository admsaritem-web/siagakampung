import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildReadinessPlan, matchMutualAid, getNeighborhoodState, ACTIONS } from "../site-actions.js";

const root = new URL("../", import.meta.url);
async function json(name) { return JSON.parse(await readFile(new URL(name, root), "utf8")); }

test("manifest and network agree on name and front agent", async () => {
  const manifest = await json("agent-manifest.json");
  const network = await json("siaga_kampung.network.json");
  assert.equal(manifest.networks[0].name, "siaga_kampung");
  assert.equal(manifest.networks[0].front_man, "siaga_coordinator");
  assert.equal(network.front_man, "siaga_coordinator");
  const names = network.tools.map((t) => t.name);
  assert.equal(new Set(names).size, names.length, "agent names unique");
  assert.ok(names.includes("siaga_coordinator"));
});

test("every website_* tool an agent lists is a real site action", async () => {
  const network = await json("siaga_kampung.network.json");
  const manifest = await json("agent-manifest.json");
  for (const agent of network.tools) {
    for (const tool of agent.tools || []) {
      if (tool.startsWith("website_")) assert.ok(ACTIONS[tool.slice(8)], `${tool} exists`);
    }
  }
  for (const name of manifest.actions.agentTools) assert.ok(ACTIONS[name], `${name} in manifest exists`);
});

test("sly_data rules name fields, never true or *", async () => {
  const network = await json("siaga_kampung.network.json");
  for (const agent of network.tools) {
    for (const rule of Object.values(agent.allow?.sly_data || {})) {
      assert.notEqual(rule, true);
      if (Array.isArray(rule)) assert.ok(!rule.includes("*"));
    }
  }
});

test("readiness plan quantities are computed, not guessed", () => {
  const plan = buildReadinessPlan({ people: 5, elderly: 1, cold_medicine: true, past_flood_cm: 40, floor: 1, checklist: { water: true } });
  assert.equal(plan.go_bag.drinking_water_litres_3_days, 45);
  assert.equal(plan.go_bag.ready_to_eat_meals, 45);
  assert.ok(plan.go_bag.cold_medicine.includes("gel packs"));
  assert.ok(plan.triggers.some((t) => t.includes("70 cm")));
  assert.equal(plan.readiness_score_pct, 13);
});

test("mutual-aid matches expose capability and zone only", () => {
  const res = matchMutualAid({ need: "generator for medicine", zone: "RT 04" });
  assert.equal(res.ok, true);
  assert.ok(res.matches.length >= 1);
  const text = JSON.stringify(res);
  assert.ok(!/whatsapp|08\d{8,}|\+\d{10,}/i.test(text), "no contact details");
  assert.equal(matchMutualAid({ need: "helicopter" }).ok, false);
});

test("desk state is honest about demo data and limits", () => {
  const state = getNeighborhoodState();
  assert.equal(state.demo_data, true);
  assert.ok(state.cannot_do.some((c) => c.includes("112")));
});
