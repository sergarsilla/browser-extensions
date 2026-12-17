/* global DarkModeRules */
const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);

async function loadSettings() {
  const { settings } = await api.storage.local.get('settings');
  return { ...DarkModeRules.DEFAULTS, ...settings, sites: { ...settings?.sites } };
}

async function pageState(tabId) {
  try {
    return await api.tabs.sendMessage(tabId, 'dark-mode:state');
  } catch {
    return null; // restricted page or opened before the extension was installed
  }
}

async function render() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  const settings = await loadSettings();
  $('enabled').checked = settings.enabled;
  let host = '';
  try {
    host = new URL(tab.url).hostname;
  } catch { /* not a URL */ }
  const state = await pageState(tab.id);
  if (!host || !state) {
    $('host').textContent = host || 'This page';
    $('state').textContent = 'Not available here (reload the page if it was open before installing).';
    for (const b of document.querySelectorAll('.modes button')) b.disabled = true;
    return;
  }
  const rule = settings.sites[host] ?? 'auto';
  $('host').textContent = host;
  const inherited = DarkModeRules.ruleFor(settings.sites, host);
  $('state').textContent = !settings.enabled ? 'Disabled everywhere'
    : state.applied ? 'Darkened by the extension'
      : inherited === 'never' ? 'Excluded' : 'Left as is (already dark)';
  for (const b of document.querySelectorAll('.modes button')) {
    b.classList.toggle('active', b.dataset.mode === rule);
    b.onclick = async () => {
      const next = await loadSettings();
      if (b.dataset.mode === 'auto') delete next.sites[host];
      else next.sites[host] = b.dataset.mode;
      await api.storage.local.set({ settings: next });
      setTimeout(render, 150);
    };
  }
}

$('enabled').addEventListener('change', async () => {
  const settings = await loadSettings();
  settings.enabled = $('enabled').checked;
  await api.storage.local.set({ settings });
  setTimeout(render, 150);
});
$('manage').addEventListener('click', () => api.runtime.openOptionsPage());

render();
