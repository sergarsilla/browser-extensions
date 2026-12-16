// Shared by content.js (classic script, no modules) and options.js.
// eslint-disable-next-line no-unused-vars
const YTT_DEFAULTS = {
  originalTitles: true, // undo auto-translated titles (via YouTube's oEmbed)
  originalThumbnails: true, // undo language-specific custom thumbnails
  originalAudio: true, // switch auto-dubbed / translated audio back to the original track
  subtitleLanguages: 'es,en', // preferred caption languages, in order
  channelVideos: true, // open channels on their Videos tab
  forceDark: true,
  hideAmbient: true, // ambient-mode glow around the player
  hidePlayerSizeButtons: true, // theater and miniplayer buttons
  hideShorts: true,
  hideChips: false, // category chips bar on Home
};
