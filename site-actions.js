// SiagaKampung site actions.
// The same functions power the page buttons, the no-key workbench, and the
// website_* tools the agent network calls. Code decides; the model explains.
// Household details never leave this browser except the aggregated results
// these functions return. No names, phone numbers, or exact addresses exist
// anywhere in this file's data model, by design.

export const CITIES = {
  semarang: { label: "Semarang", lat: -6.97, lon: 110.42 },
  jakarta: { label: "Jakarta", lat: -6.2, lon: 106.85 },
  bandung: { label: "Bandung", lat: -6.91, lon: 107.61 },
  surabaya: { label: "Surabaya", lat: -7.25, lon: 112.75 },
  yogyakarta: { label: "Yogyakarta", lat: -7.79, lon: 110.36 },
};

// Fictional demo registry. A real deployment replaces this with the
// neighborhood's own published capabilities. Zones only, never owners.
export const DEMO_RESOURCES = [
  { capability: "boat", label: "Flat-bottom boat (perahu) for flooded lanes", zone: "RT 02", capacity: "6 people per trip", status: "available" },
  { capability: "generator", label: "2 kVA generator (genset)", zone: "RT 04", capacity: "medicine fridge + lights", status: "available" },
  { capability: "medicine_fridge", label: "Medicine fridge on backup power", zone: "RT 04", capacity: "insulin and similar, labelled bags", status: "available" },
  { capability: "pickup_vehicle", label: "Pickup truck (mobil bak terbuka)", zone: "RT 01", capacity: "evacuation of goods and elderly", status: "on_request" },
  { capability: "first_aid", label: "First-aid volunteer team (PMI-trained)", zone: "RT 03", capacity: "basic wound care, blood-pressure checks", status: "available" },
  { capability: "shelter", label: "Community hall shelter (balai warga)", zone: "RT 05", capacity: "80 people, dry floor, toilets", status: "available" },
  { capability: "shelter", label: "Mosque hall shelter", zone: "RT 02", capacity: "50 people", status: "on_request" },
  { capability: "clean_water", label: "Clean-water refill point (air bersih)", zone: "RT 03", capacity: "gallon refills while supply lasts", status: "available" },
];

const NEED_ALIASES = {
  boat: ["boat", "perahu", "evacuat"],
  generator: ["generator", "genset", "power"],
  medicine_fridge: ["medicine", "insulin", "fridge", "cold", "obat"],
  pickup_vehicle: ["pickup", "truck", "vehicle", "mobil", "transport"],
  first_aid: ["first aid", "first-aid", "medical", "p3k", "volunteer", "luka"],
  shelter: ["shelter", "hall", "balai", "sleep", "mengungsi", "pengungsian"],
  clean_water: ["water", "air bersih", "drinking"],
};

function bad(reason) { return { ok: false, reason }; }
function num(v, fallback) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }

export function getNeighborhoodState() {
  return {
    ok: true,
    desk: "SiagaKampung neighborhood readiness desk",
    demo_data: true,
    note: "Resource registry on this demo site is fictional. Hazard data is live.",
    zones: ["RT 01", "RT 02", "RT 03", "RT 04", "RT 05"],
    capabilities: [...new Set(DEMO_RESOURCES.map((r) => r.capability))],
    partner: "Posko Tetangga desk (called only after a consent card)",
    cannot_do: [
      "order or pay for supplies",
      "dispatch rescue teams (call 112 for emergencies)",
      "share any neighbor's name or phone number",
      "declare a place safe",
    ],
    official_sources: ["BMKG (bmkg.go.id) for earthquake and weather warnings", "local BPBD for evacuation orders"],
  };
}

export async function checkHazards(args = {}) {
  let lat = num(args.latitude, NaN), lon = num(args.longitude, NaN), place = args.place || "";
  const key = String(args.city || place).trim().toLowerCase();
  if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && CITIES[key]) {
    lat = CITIES[key].lat; lon = CITIES[key].lon; place = CITIES[key].label;
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return bad("Name one of Semarang, Jakarta, Bandung, Surabaya, Yogyakarta, or give latitude and longitude.");
  }
  const fetchedAt = new Date().toISOString();
  const result = { ok: true, place: place || `${lat}, ${lon}`, latitude: lat, longitude: lon, fetched_at: fetchedAt, sources: [] };

  // Rainfall: Open-Meteo hourly forecast, next 72 hours.
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=precipitation,precipitation_probability&forecast_days=3&timezone=Asia%2FJakarta`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
    const data = await res.json();
    const mm = (data.hourly?.precipitation || []).slice(0, 72).map((v) => num(v, 0));
    const prob = (data.hourly?.precipitation_probability || []).slice(0, 72).map((v) => num(v, 0));
    result.rain_72h_total_mm = Math.round(mm.reduce((a, b) => a + b, 0) * 10) / 10;
    result.rain_peak_hour_mm = Math.round(Math.max(0, ...mm) * 10) / 10;
    result.rain_peak_probability_pct = Math.max(0, ...prob);
    result.sources.push("Open-Meteo forecast (api.open-meteo.com)");
  } catch (e) {
    result.rain_error = `Rain forecast unavailable right now (${e.message}). Do not estimate rain; check BMKG.`;
  }

  // Earthquakes: USGS catalog, M4+ within 500 km, last 30 days.
  try {
    const start = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const url = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&latitude=${lat}&longitude=${lon}&maxradiuskm=500&minmagnitude=4&starttime=${start}&limit=5&orderby=time`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`USGS answered ${res.status}`);
    const data = await res.json();
    result.recent_quakes_m4plus_500km_30d = (data.features || []).map((f) => ({
      magnitude: f.properties.mag,
      place: f.properties.place,
      time_utc: new Date(f.properties.time).toISOString(),
      tsunami_flag: f.properties.tsunami === 1,
    }));
    result.sources.push("USGS earthquake catalog (earthquake.usgs.gov)");
  } catch (e) {
    result.quake_error = `Earthquake catalog unavailable right now (${e.message}). Check BMKG.`;
  }

  // Risk band is computed by code from the figures above, never by the model.
  const rain = result.rain_72h_total_mm;
  const strongest = Math.max(0, ...(result.recent_quakes_m4plus_500km_30d || []).map((q) => q.magnitude || 0));
  let band = "routine", why = [];
  if (rain !== undefined) {
    if (rain >= 100) { band = "act tonight"; why.push(`72-hour rain total ${rain} mm is heavy for low-lying lanes`); }
    else if (rain >= 50) { band = "prepare"; why.push(`72-hour rain total ${rain} mm can flood known low spots`); }
    else why.push(`72-hour rain total ${rain} mm is modest`);
  }
  if (strongest >= 5.5) { if (band === "routine") band = "prepare"; why.push(`a M${strongest} quake was recorded within 500 km in the last 30 days`); }
  result.risk_band = band;
  result.risk_reasons = why;
  result.official_check = "Confirm warnings with BMKG and your local BPBD before acting; this desk never declares a place safe.";
  return result;
}

export function buildReadinessPlan(args = {}) {
  const people = Math.max(1, Math.min(30, Math.round(num(args.people, 4))));
  const elderly = Math.max(0, Math.min(people, Math.round(num(args.elderly, 0))));
  const infant = Boolean(args.infant);
  const coldMedicine = Boolean(args.cold_medicine);
  const floodCm = Math.max(0, Math.min(300, num(args.past_flood_cm, 0)));
  const floor = Math.max(1, Math.min(10, Math.round(num(args.floor, 1))));
  const checklist = args.checklist && typeof args.checklist === "object" ? args.checklist : {};

  const waterLitres = people * 3 * 3; // 3 L per person per day, 3 days
  const plan = {
    ok: true,
    household: { people, elderly, infant, cold_medicine: coldMedicine, past_flood_cm: floodCm, floor },
    go_bag: {
      drinking_water_litres_3_days: waterLitres,
      ready_to_eat_meals: people * 9,
      note: "Rotate water and food every 6 months; keep the bag where floodwater reaches last.",
    },
    triggers: [],
    buddy_checkins: elderly > 0
      ? "Pair each elderly member with one named buddy in the same lane; check in at 06:00 and 18:00 during heavy rain."
      : "Agree one buddy household in the same lane; check in morning and evening during heavy rain.",
    documents: "Copies of KTP/KK, land and insurance papers in one sealed pouch, photographed to a phone that leaves with you.",
  };
  if (floodCm >= 30) plan.triggers.push(`Your street has flooded ${floodCm} cm before: move electronics, documents, and medicine above ${floodCm + 30} cm when rain passes 50 mm in a day, and leave for the hall shelter before water reaches knee height.`);
  else if (floodCm > 0) plan.triggers.push(`Past flooding of ${floodCm} cm: lift valuables off the floor during heavy-rain warnings and keep sandals and a torch by the door.`);
  else plan.triggers.push("No past flooding recorded: still agree the route to the nearest hall shelter and walk it once in daylight.");
  if (floor === 1) plan.triggers.push("Ground floor: nothing irreplaceable sleeps on the floor during the rainy season.");
  if (infant) plan.go_bag.infant = "Formula/food for 3 days, diapers x18, one change of clothes in a sealed bag, and the child's health book (buku KIA) copy.";
  if (coldMedicine) plan.go_bag.cold_medicine = "Cooler bag with 2 frozen gel packs (about 8-12 hours), plus a written request route to the posko medicine fridge before the packs melt. Never guess storage temperatures; follow the medicine label.";
  if (elderly > 0) plan.go_bag.elderly = "7 days of regular medicine in a labelled pouch, glasses spare, torch, and a whistle by the bed.";

  const items = ["water", "food", "documents", "torch", "power_bank", "medicine", "buddy", "route_walked"];
  const done = items.filter((i) => checklist[i]);
  plan.readiness_score_pct = Math.round((done.length / items.length) * 100);
  plan.missing = items.filter((i) => !checklist[i]);
  plan.weakest_first = plan.missing[0] || "nothing missing; re-check expiry dates";
  return plan;
}

export function matchMutualAid(args = {}) {
  const need = String(args.need || args.capability || "").toLowerCase();
  const zone = String(args.zone || "").toUpperCase();
  let capability = Object.keys(NEED_ALIASES).find((c) => need.includes(c.replace("_", " ")) || need.includes(c));
  if (!capability) capability = Object.keys(NEED_ALIASES).find((c) => NEED_ALIASES[c].some((a) => need.includes(a)));
  if (!capability) {
    return bad(`Say which capability you need: ${[...new Set(DEMO_RESOURCES.map((r) => r.capability))].join(", ")}.`);
  }
  const matches = DEMO_RESOURCES
    .filter((r) => r.capability === capability)
    .sort((a, b) => (zone && a.zone === zone ? -1 : 0) - (zone && b.zone === zone ? -1 : 0))
    .map((r) => ({ ...r, demo_data: true, contact: "Request through the posko desk; the owner's name and number are never shared." }));
  return {
    ok: true,
    capability,
    matches,
    privacy: "Matches show capability and RT zone only. No names or phone numbers exist in this registry.",
    next_step: matches.length
      ? "Ask the posko desk to confirm one match; a match is a request, not a promise."
      : "No local match. Ask the partner Posko Tetangga desk (consent card first).",
  };
}

export async function saveReadinessPlan(args = {}) {
  const plan = args.plan && typeof args.plan === "object" ? args.plan : buildReadinessPlan(args);
  if (!plan.ok) return plan;
  const record = { saved_at: new Date().toISOString(), plan };
  const text = JSON.stringify(record);
  let receipt = "sha256-unavailable";
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    receipt = "sha256:" + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch { /* receipt stays labelled unavailable */ }
  localStorage.setItem("siagakampung.plan", text);
  return { ok: true, saved_in: "this browser only (localStorage)", receipt, saved_at: record.saved_at, readiness_score_pct: plan.readiness_score_pct };
}

export const ACTIONS = {
  get_neighborhood_state: {
    effect: "read",
    description: "Read the desk's zones, capabilities, limits, and official sources.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    run: () => getNeighborhoodState(),
  },
  check_hazards: {
    effect: "read",
    description: "Live 72-hour rainfall forecast (Open-Meteo) and recent M4+ earthquakes within 500 km (USGS) for a city or coordinates, with a code-computed risk band.",
    parameters: {
      type: "object",
      properties: {
        city: { type: "string", enum: ["Semarang", "Jakarta", "Bandung", "Surabaya", "Yogyakarta"], description: "City name, if one of these." },
        latitude: { type: "number" },
        longitude: { type: "number" },
      },
      additionalProperties: false,
    },
    run: (args) => checkHazards(args),
  },
  build_readiness_plan: {
    effect: "read",
    description: "Compute a household readiness plan (go-bag quantities, triggers, readiness score) from household facts. No names or addresses.",
    parameters: {
      type: "object",
      properties: {
        people: { type: "integer", minimum: 1, maximum: 30 },
        elderly: { type: "integer", minimum: 0 },
        infant: { type: "boolean" },
        cold_medicine: { type: "boolean", description: "Medicine that must stay refrigerated." },
        past_flood_cm: { type: "number", description: "Deepest past flooding on the street, in cm." },
        floor: { type: "integer", minimum: 1 },
        checklist: { type: "object", description: "Booleans for water, food, documents, torch, power_bank, medicine, buddy, route_walked." },
      },
      additionalProperties: false,
    },
    run: (args) => buildReadinessPlan(args),
  },
  match_mutual_aid: {
    effect: "read",
    description: "Match a needed capability to neighborhood resources (demo registry). Returns capability and RT zone only, never owner identity.",
    parameters: {
      type: "object",
      properties: {
        need: { type: "string", description: "Capability needed, e.g. generator, boat, shelter, medicine fridge." },
        zone: { type: "string", description: "RT zone if known, e.g. RT 04." },
      },
      required: ["need"],
      additionalProperties: false,
    },
    run: (args) => matchMutualAid(args),
  },
  save_readiness_plan: {
    effect: "irreversible",
    description: "Save the readiness plan in this browser only, with a SHA-256 receipt. The runtime shows a confirmation dialog first.",
    parameters: {
      type: "object",
      properties: {
        people: { type: "integer" }, elderly: { type: "integer" }, infant: { type: "boolean" },
        cold_medicine: { type: "boolean" }, past_flood_cm: { type: "number" }, floor: { type: "integer" },
      },
      additionalProperties: false,
    },
    run: (args) => saveReadinessPlan(args),
  },
};
