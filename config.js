/**
 * Delt konfiguration for Radio Arkivet.
 * Bruges både af serveren (poller.js/server.js via require) og af
 * dashboardet i browseren (playlist.html via <script src="config.js">).
 * Skift kun "stream" hvis Radio Cecilia flytter til et andet
 * RadioKing-id/slug - både poller og dashboard følger automatisk med.
 */
(function (root, factory) {
  var config = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = config;
  }
  if (root) {
    root.CeciliaConfig = config;
  }
})(typeof window !== "undefined" ? window : undefined, function () {
  return {
    stream: "https://listen.radioking.com/radio/946191/stream/1017786",
    pollIntervalMs: 10000
  };
});
