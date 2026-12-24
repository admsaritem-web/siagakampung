// Read-only actions SiagaKampung shares with other agent websites.
// callerOrigins ["*"] is safe here because every shared read returns only
// what the public page shows: demo capability zones and public hazard data.
// No write is shared; saving a plan stays on this site's own page.
import { getNeighborhoodState, checkHazards, matchMutualAid } from "../site-actions.js";

export const BRIDGE_ACTIONS = {
  get_neighborhood_state: { effect: "read", callerOrigins: ["*"], run: () => getNeighborhoodState() },
  check_hazards: { effect: "read", callerOrigins: ["*"], run: (args) => checkHazards(args || {}) },
  match_mutual_aid: { effect: "read", callerOrigins: ["*"], run: (args) => matchMutualAid(args || {}) },
};
