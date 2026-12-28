"use strict";

/**
 * Oversætter en RadioKing lytter-stream-URL (den slags der står i
 * config.js's "stream"-variabel) til RadioKings offentlige
 * "now playing"-widget-endpoint, og henter aktuelt spor derfra.
 *
 * RadioKing understøtter to adresseformer:
 *  - Numerisk radio-id:  listen.radioking.com/radio/<id>/stream/<n>
 *    -> https://api.radioking.io/widgets/api/v1/radio/<id>/track/current
 *  - Radio-slug:         play.radioking.io/<slug> eller
 *                        www.radioking.com/play/<slug>
 *    -> https://api.radioking.io/widget/radio/<slug>/track/current
 */

const NUMERIC_ID_RE = /radioking\.com\/radio\/(\d+)\/stream/i;
const SLUG_PLAY_RE = /play\.radioking\.io\/([a-z0-9][a-z0-9_-]*)/i;
const SLUG_WWW_RE = /radioking\.com\/play\/([a-z0-9][a-z0-9_-]*)/i;

function getTrackEndpoint(streamUrl) {
  const numericMatch = streamUrl.match(NUMERIC_ID_RE);
  if (numericMatch) {
    return `https://api.radioking.io/widgets/api/v1/radio/${numericMatch[1]}/track/current`;
  }
  const slugMatch = streamUrl.match(SLUG_PLAY_RE) || streamUrl.match(SLUG_WWW_RE);
  if (slugMatch) {
    return `https://api.radioking.io/widget/radio/${slugMatch[1]}/track/current`;
  }
  throw new Error(`Kunne ikke genkende RadioKing stream-URL: ${streamUrl}`);
}

async function fetchCurrentTrack(streamUrl) {
  const endpoint = getTrackEndpoint(streamUrl);
  const response = await fetch(endpoint, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) {
    throw new Error(`RadioKing API svarede ${response.status} ${response.statusText}`);
  }
  return response.json();
}

module.exports = { getTrackEndpoint, fetchCurrentTrack };
