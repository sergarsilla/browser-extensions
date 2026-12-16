const api = globalThis.browser ?? globalThis.chrome;

export const DEFAULT_SETTINGS = {
  flag: true, // always-on flag from the offline table (no network)
  tls: true, // Firefox: capture certificate/TLS details per navigation
  online: true, // popup: RDAP + ipinfo.io lookups when opened
  dnsLookups: true, // Tech tab: TXT/MX/NS/SOA/CNAME via public DoH
  fetchResources: true, // Tech tab: external scripts, robots.txt and fingerprint probe paths
};

export async function getSettings() {
  const { settings } = await api.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...settings };
}

export async function saveSettings(settings) {
  await api.storage.local.set({ settings });
}
