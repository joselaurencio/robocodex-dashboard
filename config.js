// Public settings for the live dashboard.
// ytKey: a YouTube Data API key restricted to this site's address
// (HTTP referrer joselaurencio.github.io/*) and to the YouTube Data API v3 only.
// That restriction is what makes it safe to sit in a public page. See README.
window.RC_CONFIG = {
  ytKey: "",
  channelId: "UCh8_Svg38qlhjtEVjOb4-MQ",
  // how often to re-check, in seconds
  channelEvery: 60,     // subscribers + total views (1 quota unit)
  videosEvery: 300,     // every video's views/likes/comments (~3 units)
  trendsEvery: 21600,   // FTC trending search (400 units), cached per browser
};
