/* global YTT_DEFAULTS */
// Isolated-world part: settings, CSS switches, original titles and thumbnails.
// Player-level tweaks (audio track, captions) live in page.js (MAIN world),
// which reads the settings from data attributes on <html>.
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const root = document.documentElement;
  const TITLE_SELECTORS = [
    '#video-title',
    'a#video-title-link',
    '.yt-lockup-metadata-view-model__title',
    '.yt-lockup-metadata-view-model-wiz__title',
    '.ytLockupMetadataViewModelTitle',
    'ytd-watch-metadata h1 yt-formatted-string',
  ].join(',');
  const CUSTOM_THUMB = /\/vi(_webp)?\/([\w-]{11})\/(hq720|hqdefault|mqdefault|sddefault|maxresdefault)_custom_\d+\.(jpg|webp)(\?.*)?$/;
  const titleCache = new Map(JSON.parse(sessionStorage.getItem('ytt-titles') ?? '[]'));
  const pending = new Map();
  let settings = { ...YTT_DEFAULTS };

  function applySwitches() {
    const flags = ['forceDark', 'hideAmbient', 'hidePlayerSizeButtons', 'hideShorts', 'hideChips', 'originalAudio', 'channelVideos'];
    for (const flag of flags) root.toggleAttribute(`data-ytt-${flag.toLowerCase()}`, Boolean(settings[flag]));
    root.dataset.yttSubtitles = settings.subtitleLanguages;
    if (settings.forceDark && !root.hasAttribute('dark')) root.setAttribute('dark', '');
  }

  // ---------- original titles ----------
  function videoIdOf(element) {
    const link = element.closest('a[href*="watch?v="]') ?? element.querySelector?.('a[href*="watch?v="]')
      ?? element.closest('ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, yt-lockup-view-model, .ytLockupViewModelHost')
        ?.querySelector('a[href*="watch?v="]');
    if (link) return new URL(link.href, location.href).searchParams.get('v');
    if (element.closest('ytd-watch-metadata')) return new URLSearchParams(location.search).get('v');
    return null;
  }

  async function originalTitle(id) {
    if (titleCache.has(id)) return titleCache.get(id);
    if (!pending.has(id)) {
      pending.set(id, fetch(`/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`, { credentials: 'omit' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const title = data?.title ?? null;
          titleCache.set(id, title);
          sessionStorage.setItem('ytt-titles', JSON.stringify([...titleCache].slice(-800)));
          return title;
        })
        .catch(() => null)
        .finally(() => pending.delete(id)));
    }
    return pending.get(id);
  }

  async function fixTitle(element) {
    const id = videoIdOf(element);
    if (!id || element.dataset.yttFor === id) return;
    element.dataset.yttFor = id;
    const title = await originalTitle(id);
    if (!title || element.dataset.yttFor !== id) return; // element recycled meanwhile
    const target = element.querySelector('span') ?? element;
    if (target.textContent.trim() !== title) target.textContent = title;
    element.title = title;
    if (element.matches('ytd-watch-metadata h1 yt-formatted-string')) document.title = `${title} - YouTube`;
  }

  // ---------- original thumbnails ----------
  function fixThumbnail(img) {
    const match = CUSTOM_THUMB.exec(img.src);
    if (match) img.src = `https://i.ytimg.com/vi${match[1] ?? ''}/${match[2]}/${match[3]}.${match[4]}`;
  }

  // ---------- channel opens on Videos ----------
  const CHANNEL_ROOT = /^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)\/?(featured)?$/;
  const VIDEOS_TAB = /^(videos|vídeos|vidéos|video)$/i;
  function openVideosTab() {
    if (!settings.channelVideos || !CHANNEL_ROOT.test(location.pathname)) return;
    let attempts = 0;
    const timer = setInterval(() => {
      const tab = [...document.querySelectorAll('yt-tab-shape')].find((t) => VIDEOS_TAB.test((t.getAttribute('tab-title') ?? t.textContent).trim()));
      if (tab) {
        clearInterval(timer);
        tab.click();
      } else if (++attempts > 20) {
        clearInterval(timer);
      }
    }, 150);
  }

  // ---------- scanning ----------
  function scan(node) {
    if (!(node instanceof Element)) return;
    if (settings.originalTitles) {
      if (node.matches(TITLE_SELECTORS)) fixTitle(node);
      for (const el of node.querySelectorAll(TITLE_SELECTORS)) fixTitle(el);
    }
    if (settings.originalThumbnails) {
      if (node.tagName === 'IMG') fixThumbnail(node);
      for (const img of node.querySelectorAll('img[src*="_custom_"]')) fixThumbnail(img);
    }
  }

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'attributes') {
        if (m.attributeName === 'src' && settings.originalThumbnails) fixThumbnail(m.target);
        else if (m.attributeName === 'href' && settings.originalTitles) scan(m.target.closest('ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, yt-lockup-view-model, .ytLockupViewModelHost') ?? m.target);
        else if (m.attributeName === 'dark' && settings.forceDark && !root.hasAttribute('dark')) root.setAttribute('dark', '');
      } else {
        for (const node of m.addedNodes) scan(node);
        if (settings.originalTitles && m.target instanceof Element && m.target.closest(TITLE_SELECTORS)) {
          const title = m.target.closest(TITLE_SELECTORS);
          delete title.dataset.yttFor; // YouTube re-rendered the text: re-apply
          fixTitle(title);
        }
      }
    }
  });

  async function start() {
    const stored = await api.storage.local.get('settings');
    settings = { ...YTT_DEFAULTS, ...stored.settings };
    applySwitches();
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'href', 'dark'] });
    scan(document.body ?? root);
    document.addEventListener('yt-navigate-finish', () => {
      openVideosTab();
      scan(document.body);
    });
    openVideosTab();
  }

  api.storage.onChanged.addListener((changes) => {
    if (changes.settings) {
      settings = { ...YTT_DEFAULTS, ...changes.settings.newValue };
      applySwitches();
    }
  });

  start();
})();
