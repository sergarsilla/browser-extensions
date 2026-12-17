// Always-on part: one event per top-level navigation (never per sub-resource).
// Records the IP the page actually came from plus its response headers, looks
// the IP up in the bundled offline table and sets the flag. No network calls.
// Revoking the "<all_urls>" host permission (options page) silences it.
import { lookupGeo } from './geo.js';
import { getSettings } from './settings.js';

const api = globalThis.browser ?? globalThis.chrome;
const isFirefox = typeof api.runtime.getBrowserInfo === 'function';
// Firefox shows the flag inside the address bar (page action); Chromium has
// no page actions in MV3, so the toolbar button carries it.
const iconTarget = api.pageAction ?? api.action;
const FILTER = { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] };
const PRIVATE_IP = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd]|fe[89ab])/i;

const tabKey = (tabId) => `tab:${tabId}`;
const tlsKey = (tabId) => `tls:${tabId}`;
const hostKey = (host) => `host:${host}`;
// Same-navigation handoff between onResponseStarted and the repaint events,
// which can run before the storage write has landed.
const latest = new Map();

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = (code) => {
  try {
    return regionNames.of(code);
  } catch {
    return code;
  }
};

function icon(name) {
  return { 16: `icons/${name}-16.png`, 32: `icons/${name}-32.png` };
}

async function describe(ip) {
  if (!ip) return { icon: icon('state/unknown'), title: 'Site info: IP unknown (served from cache?)' };
  if (PRIVATE_IP.test(ip)) return { icon: icon('state/private'), title: `Private / local address ${ip}` };
  const geo = await lookupGeo(ip);
  if (geo.cdn) {
    const name = geo.cdn === 'Cloudflare' ? 'state/cdn-cloudflare' : 'state/cdn';
    return { icon: icon(name), title: `${geo.cdn} (CDN / proxy, origin hidden) — ${ip}`, cdn: geo.cdn };
  }
  if (geo.country) {
    return { icon: icon(`flags/${geo.country.toLowerCase()}`), title: `${countryName(geo.country)} — ${ip}`, country: geo.country };
  }
  return { icon: icon('state/unknown'), title: `No location data — ${ip}` };
}

async function paint(tabId, record) {
  const view = await describe(record?.ip);
  try {
    await iconTarget.setIcon({ tabId, path: view.icon });
    await iconTarget.setTitle({ tabId, title: view.title });
  } catch {
    // the tab was closed meanwhile, or the flag is missing for a new country code
  }
}

async function recordFor(tabId, url) {
  const key = tabKey(tabId);
  const host = new URL(url).hostname;
  const fresh = latest.get(tabId);
  if (fresh?.host === host && fresh.ip) return fresh;
  const stored = (await api.storage.session.get(key))[key];
  if (stored?.host === host && stored.ip) return stored;
  // Navigations served from cache carry no IP: reuse the last one seen for the host,
  // or ask Firefox's resolver (local cache, no extra traffic in practice).
  const known = (await api.storage.session.get(hostKey(host)))[hostKey(host)];
  if (known) return { host, ip: known };
  if (api.dns?.resolve) {
    try {
      const { addresses } = await api.dns.resolve(host);
      return { host, ip: addresses.find((a) => !a.includes(':')) ?? addresses[0] };
    } catch {
      return { host };
    }
  }
  return { host };
}

api.webRequest.onResponseStarted.addListener(
  async (details) => {
    if (details.tabId < 0) return;
    const host = new URL(details.url).hostname;
    latest.set(details.tabId, { host, ip: details.ip });
    if (!(await getSettings()).flag) return;
    const record = {
      host,
      url: details.url,
      ip: details.ip,
      statusCode: details.statusCode,
      fromCache: details.fromCache,
      headers: details.responseHeaders ?? [],
      time: Date.now(),
    };
    const update = { [tabKey(details.tabId)]: record };
    if (details.ip) update[hostKey(host)] = details.ip;
    await api.storage.session.set(update);
  },
  FILTER,
  isFirefox ? ['responseHeaders'] : ['responseHeaders', 'extraHeaders'],
);

if (isFirefox && api.webRequest.getSecurityInfo) {
  // getSecurityInfo only works inside a blocking onHeadersReceived listener.
  // It is limited to top-level documents and resolves in a few ms.
  api.webRequest.onHeadersReceived.addListener(
    async (details) => {
      if (details.tabId < 0 || !details.url.startsWith('https:') || !(await getSettings()).tls) return {};
      try {
        const info = await api.webRequest.getSecurityInfo(details.requestId, {});
        const cert = info.certificates?.[0];
        await api.storage.session.set({
          [tlsKey(details.tabId)]: {
            url: details.url,
            state: info.state,
            protocol: info.protocolVersion,
            cipher: info.cipherSuite,
            subject: cert?.subject,
            issuer: cert?.issuer,
            notAfter: cert?.validity?.end,
            weakness: Boolean(info.weaknessReasons?.length),
            certificateTransparencyStatus: info.certificateTransparencyStatus,
            hsts: info.hsts,
            errorMessage: info.errorMessage,
          },
        });
      } catch {
        // security info is unavailable for some responses (e.g. from cache)
      }
      return {};
    },
    FILTER,
    ['blocking'],
  );
}

// Toolbar/page-action state is reset when a tab navigates, so repaint once the
// new document is committed and again at DOMContentLoaded.
const repaint = async ({ tabId, frameId, url }) => {
  if (frameId !== 0 || !/^https?:/.test(url) || !(await getSettings()).flag) return;
  await paint(tabId, await recordFor(tabId, url));
};
const navigationFilter = { url: [{ schemes: ['http', 'https'] }] };
api.webNavigation.onCommitted.addListener(repaint, navigationFilter);
api.webNavigation.onDOMContentLoaded.addListener(repaint, navigationFilter);

// Firefox installs MV3 add-ons without host access and marks the toolbar
// button with a dot until it is granted; send the user to the one-click grant.
api.runtime.onInstalled.addListener(async () => {
  if (!(await api.permissions.contains({ origins: ['<all_urls>'] }))) api.runtime.openOptionsPage();
});

api.tabs.onRemoved.addListener((tabId) => {
  latest.delete(tabId);
  return api.storage.session.remove([tabKey(tabId), tlsKey(tabId)]);
});
