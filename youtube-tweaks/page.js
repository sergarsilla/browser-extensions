// MAIN-world part: talks to YouTube's player API (#movie_player), which the
// isolated content script cannot reach. Settings arrive as data attributes on
// <html> set by content.js.
(() => {
  const root = document.documentElement;
  const enabled = (flag) => root.hasAttribute(`data-ytt-${flag}`);

  // Audio track objects use minified property names; find the nested info
  // object by shape ({ name, id, isAutoDubbed }) instead of by key.
  function trackInfo(track) {
    for (const value of Object.values(track)) {
      if (value && typeof value === 'object' && 'isAutoDubbed' in value) return value;
    }
    return {};
  }

  function isOriginal(track) {
    const info = trackInfo(track);
    if (/original/i.test(info.name ?? '')) return true;
    // The track id carries a base64 protobuf that names the "original" track.
    try {
      return atob(String(track.id).split(';')[1].replace(/-/g, '+').replace(/_/g, '/')).includes('original');
    } catch {
      return false;
    }
  }

  function fixAudio(player) {
    if (!enabled('originalaudio') || typeof player.getAvailableAudioTracks !== 'function') return;
    const tracks = player.getAvailableAudioTracks() ?? [];
    if (tracks.length < 2) return;
    const original = tracks.find(isOriginal);
    const current = player.getAudioTrack?.();
    if (original && current && original.id !== current.id) player.setAudioTrack(original);
  }

  function fixCaptions(player) {
    const preferred = (root.dataset.yttSubtitles ?? '').split(',').map((l) => l.trim()).filter(Boolean);
    if (!preferred.length) return;
    let current;
    let available;
    try {
      current = player.getOption('captions', 'track');
      available = player.getOption('captions', 'tracklist') ?? [];
    } catch {
      return; // captions module not loaded: captions are off
    }
    if (!current?.languageCode || preferred.includes(current.languageCode.split('-')[0])) return;
    const target = preferred.map((lang) => available.find((t) => t.languageCode.split('-')[0] === lang)).find(Boolean);
    if (target) player.setOption('captions', 'track', { languageCode: target.languageCode });
  }

  // The player loads asynchronously and, a few seconds in, swaps its
  // placeholder track for the locale's dub; keep correcting for the first
  // 10 s of each video, then leave manual choices alone.
  let timer;
  function onVideo() {
    clearInterval(timer);
    let attempts = 0;
    timer = setInterval(() => {
      const player = document.getElementById('movie_player');
      attempts += 1;
      if (player) {
        fixAudio(player);
        fixCaptions(player);
      }
      if (attempts > 40) clearInterval(timer);
    }, 250);
  }

  document.addEventListener('yt-navigate-finish', onVideo);
  // Turning captions on later in the video: re-check on the "c" key or CC button.
  document.addEventListener('click', (event) => {
    if (event.target.closest?.('.ytp-subtitles-button')) setTimeout(() => fixCaptions(document.getElementById('movie_player')), 800);
  }, true);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'c' && !event.target.closest?.('input, textarea, [contenteditable]')) {
      setTimeout(() => fixCaptions(document.getElementById('movie_player')), 800);
    }
  }, true);
  onVideo();
})();
