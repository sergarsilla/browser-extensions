// Proxy profiles applied through proxy.settings: a one-off browser setting, so
// there is no per-request listener and no cost whether a proxy is on or off.

export const api = globalThis.browser ?? globalThis.chrome;
export const isFirefox = typeof api.runtime.getBrowserInfo === 'function';
export const TYPES = { http: 'HTTP/HTTPS', socks5: 'SOCKS5', socks4: 'SOCKS4' };
export const DEFAULT_BYPASS = 'localhost, 127.0.0.1, ::1';
const CHROMIUM_SCOPE = { scope: 'regular' };
const COLORS = ['#d92d20', '#7c3aed', '#2563eb', '#0f766e', '#c2410c', '#be185d'];

export function newProxy(index = 0) {
  return {
    id: crypto.randomUUID(),
    title: 'Proxy',
    color: COLORS[index % COLORS.length],
    type: 'http',
    host: '127.0.0.1',
    port: 8080,
    proxyDNS: true,
  };
}

export async function loadState() {
  const { state, config } = await api.storage.local.get(['state', 'config']);
  if (state) return state;
  // v1 stored a single { scheme, host, port } under "config".
  const first = { ...newProxy(), ...(config ? { type: config.scheme, host: config.host, port: config.port } : {}) };
  return { proxies: [first], bypass: DEFAULT_BYPASS, active: null, last: first.id };
}

export function saveState(state) {
  return api.storage.local.set({ state });
}

export function validate(proxy) {
  if (!TYPES[proxy.type]) return 'Unknown proxy type';
  if (!proxy.title.trim()) return 'Title is required';
  if (!/^[\w.:-]+$/.test(proxy.host)) return 'Invalid host';
  if (!Number.isInteger(proxy.port) || proxy.port < 1 || proxy.port > 65535) return 'Port must be 1-65535';
  return null;
}

const bypassList = (bypass) => bypass.split(/[\s,]+/).map((h) => h.trim()).filter(Boolean);

function firefoxValue(proxy, bypass) {
  const address = `${proxy.host}:${proxy.port}`;
  const passthrough = bypassList(bypass).join(', ');
  if (proxy.type === 'http') return { proxyType: 'manual', http: address, httpProxyAll: true, passthrough };
  return {
    proxyType: 'manual',
    socks: address,
    socksVersion: proxy.type === 'socks4' ? 4 : 5,
    proxyDNS: proxy.type === 'socks5' && proxy.proxyDNS,
    passthrough,
  };
}

function chromiumValue(proxy, bypass) {
  return {
    mode: 'fixed_servers',
    rules: {
      singleProxy: { scheme: proxy.type, host: proxy.host, port: proxy.port },
      bypassList: bypassList(bypass),
    },
  };
}

/** 'this' | 'other' (another extension or policy owns the setting) | 'free' */
export async function control() {
  const { levelOfControl } = await api.proxy.settings.get(isFirefox ? {} : { incognito: false });
  if (levelOfControl === 'controlled_by_this_extension') return 'this';
  if (levelOfControl === 'controlled_by_other_extensions' || levelOfControl === 'not_controllable') return 'other';
  return 'free';
}

export async function updateBadge(proxy) {
  await api.action.setBadgeText({ text: proxy ? proxy.title.slice(0, 4) : '' });
  await api.action.setTitle({ title: proxy ? `Proxy: ${proxy.title} (${proxy.host}:${proxy.port})` : 'Proxy: off' });
  if (proxy) await api.action.setBadgeBackgroundColor({ color: proxy.color });
}

export async function activate(state, id) {
  const proxy = state.proxies.find((p) => p.id === id);
  if (!proxy) throw new Error('Unknown proxy');
  const value = isFirefox ? firefoxValue(proxy, state.bypass) : chromiumValue(proxy, state.bypass);
  await api.proxy.settings.set(isFirefox ? { value } : { value, ...CHROMIUM_SCOPE });
  const next = { ...state, active: id, last: id };
  await saveState(next);
  await updateBadge(proxy);
  return next;
}

export async function deactivate(state) {
  await api.proxy.settings.clear(isFirefox ? {} : CHROMIUM_SCOPE);
  const next = { ...state, active: null };
  await saveState(next);
  await updateBadge(null);
  return next;
}

/** Keyboard shortcut: off <-> last used proxy. */
export async function toggle() {
  const state = await loadState();
  if (state.active && (await control()) === 'this') return deactivate(state);
  const id = state.last ?? state.proxies[0]?.id;
  return id ? activate(state, id) : state;
}

/** Restores badge and setting consistency after a browser restart. */
export async function sync() {
  const state = await loadState();
  const owned = (await control()) === 'this';
  if (state.active && !owned) return deactivate(state);
  await updateBadge(owned ? state.proxies.find((p) => p.id === state.active) : null);
  return state;
}

/** FoxyProxy (v8+) export -> profiles. PAC and HTTPS-to-proxy entries are skipped. */
export function importFoxyProxy(json) {
  const data = Array.isArray(json?.data) ? json.data : [];
  const proxies = [];
  const skipped = [];
  data.forEach((item, index) => {
    const type = item.type === 'https' ? null : item.type;
    if (!TYPES[type] || !item.hostname) {
      skipped.push(item.title || item.hostname || item.type);
      return;
    }
    proxies.push({
      ...newProxy(index),
      title: item.title || `${item.hostname}:${item.port}`,
      color: /^#[0-9a-f]{6}$/i.test(item.color ?? '') ? item.color : newProxy(index).color,
      type,
      host: item.hostname,
      port: Number(item.port),
      proxyDNS: item.proxyDNS !== false,
    });
  });
  return { proxies, bypass: typeof json?.passthrough === 'string' ? json.passthrough : null, skipped };
}
