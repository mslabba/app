// Display-board mode write (organizer-only).
//
// POST /events/{event_id}/display-mode { mode: "player" | "teams" }.
// The boards follow the `display_mode` field on the Firestore
// auction_state doc, so this is the single write the operator console
// needs.
//
// No axios import here: the installed axios is ESM and this repo's
// Jest setup cannot parse it, so the caller injects its post function
// (an `axios.post` wrapper in the app, a mock in tests). The API base
// is read at call time so tests can set the env var before calling.
export const DISPLAY_MODES = ['player', 'teams'];

export async function setDisplayMode(eventId, mode, authHeaders, post) {
  if (!DISPLAY_MODES.includes(mode)) {
    throw new Error(`Unknown display mode: ${mode}`);
  }
  const { data } = await post(
    `${process.env.REACT_APP_BACKEND_URL}/api/events/${eventId}/display-mode`,
    { mode },
    { headers: authHeaders() }
  );
  return data;
}
