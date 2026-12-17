/* global DarkModeRules */
// Decides per page whether to darken it. Afterwards it only watches the
// attributes of <html> and <body>, where sites switch themes, so a theme
// applied late (account setting, another extension) is not inverted back to
// white. Sites that are already dark (natively or via prefers-color-scheme)
// are detected and left alone. The verdict per host is cached so known light
// sites are darkened before first paint on the next visit.
(() => {
  if (window.top !== window) return;
  const api = globalThis.browser ?? globalThis.chrome;
  const root = document.documentElement;
  const host = location.hostname;
  const ATTR = 'data-dark-mode';
  const MEDIA_ATTR = 'data-dark-mode-media';
  let applied = false;
  let marked = false;

  const set = (on) => {
    applied = on;
    root.toggleAttribute(ATTR, on);
  };

  function parseColor(value) {
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(value);
    return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
  }

  const luminance = ({ r, g, b }) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

  function backgroundAt(element) {
    for (let el = element; el; el = el.parentElement) {
      const color = parseColor(getComputedStyle(el).backgroundColor);
      if (color && color.a > 0.5) return luminance(color);
    }
    // Transparent all the way up: the canvas colour, dark only if the page opts in.
    return /dark/.test(getComputedStyle(root).colorScheme) && matchMedia('(prefers-color-scheme: dark)').matches ? 0.1 : 1;
  }

  /** true when the page already looks dark. */
  function looksDark() {
    if (!document.body) return false;
    const w = innerWidth;
    const h = innerHeight;
    const points = [[0.5, 0.5], [0.25, 0.3], [0.75, 0.3], [0.25, 0.75], [0.75, 0.75], [0.5, 0.12]];
    let dark = 0;
    let sampled = 0;
    for (const [x, y] of points) {
      const el = document.elementFromPoint(w * x, h * y);
      if (!el || el.closest('img, video, canvas, picture, iframe')) continue;
      sampled += 1;
      if (backgroundAt(el) < 0.35) dark += 1;
    }
    const text = parseColor(getComputedStyle(document.body).color);
    if (text && luminance(text) > 0.65) dark += 1;
    return dark > (sampled + 1) / 2;
  }

  // Elements painted with CSS background images (hero banners, avatars) are
  // media too; mark the big ones once so they are not shown as negatives.
  function markBackgroundImages() {
    const all = document.body?.getElementsByTagName('*') ?? [];
    const limit = Math.min(all.length, 4000);
    for (let i = 0; i < limit; i += 1) {
      const el = all[i];
      const bg = getComputedStyle(el).backgroundImage;
      if (bg.includes('url(') && !bg.includes('.svg') && el.clientWidth * el.clientHeight > 2500) el.setAttribute(MEDIA_ATTR, '');
    }
  }

  async function remember(verdict) {
    const { autoCache = {} } = await api.storage.local.get('autoCache');
    if (autoCache[host] === verdict) return;
    delete autoCache[host];
    autoCache[host] = verdict;
    const hosts = Object.keys(autoCache);
    for (const old of hosts.slice(0, Math.max(0, hosts.length - DarkModeRules.CACHE_LIMIT))) delete autoCache[old];
    await api.storage.local.set({ autoCache });
  }

  function whenReady(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true });
    else fn();
  }

  async function start() {
    const stored = await api.storage.local.get(['settings', 'autoCache']);
    const settings = { ...DarkModeRules.DEFAULTS, ...stored.settings };
    const rule = DarkModeRules.ruleFor(settings.sites, host);
    if (!settings.enabled || rule === 'never') return;
    if (rule === 'always') {
      set(true);
      whenReady(() => requestIdleCallback(markBackgroundImages));
      return;
    }
    if (stored.autoCache?.[host] === 'light') set(true); // known light site: no white flash

    // Verify on DOMContentLoaded and once more after load (late themes).
    // getComputedStyle reports the page's own colours, unaffected by the filter.
    const check = () => {
      const needsDark = !looksDark();
      const changed = needsDark !== applied;
      if (changed) set(needsDark);
      remember(needsDark ? 'light' : 'dark');
      if (needsDark && (changed || !marked)) {
        marked = true;
        requestIdleCallback(markBackgroundImages);
      }
    };
    let pending = 0;
    const recheck = () => {
      clearTimeout(pending);
      pending = setTimeout(check, 300);
    };
    whenReady(() => {
      check();
      addEventListener('load', () => setTimeout(check, 500), { once: true });
      // Our own attribute is excluded so applying the filter cannot re-trigger.
      const watch = new MutationObserver((mutations) => {
        if (mutations.some((m) => m.attributeName !== ATTR && m.attributeName !== MEDIA_ATTR)) recheck();
      });
      watch.observe(root, { attributes: true });
      if (document.body) watch.observe(document.body, { attributes: true });
    });
  }

  // Popup asks for the current state.
  api.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message === 'dark-mode:state') reply({ applied, host });
  });

  // Rule changes from the popup apply without reloading.
  api.storage.onChanged.addListener((changes) => {
    if (!changes.settings) return;
    const settings = { ...DarkModeRules.DEFAULTS, ...changes.settings.newValue };
    const rule = DarkModeRules.ruleFor(settings.sites, host);
    if (!settings.enabled || rule === 'never') set(false);
    else if (rule === 'always') set(true);
    else set(!looksDark());
    if (applied) requestIdleCallback(markBackgroundImages);
  });

  start();
})();
