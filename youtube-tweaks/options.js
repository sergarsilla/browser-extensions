/* global YTT_DEFAULTS */
const api = globalThis.browser ?? globalThis.chrome;

async function init() {
  const { settings: stored } = await api.storage.local.get('settings');
  const settings = { ...YTT_DEFAULTS, ...stored };
  for (const [key, value] of Object.entries(settings)) {
    const input = document.getElementById(key);
    if (!input) continue;
    const isBox = input.type === 'checkbox';
    if (isBox) input.checked = value;
    else input.value = value;
    input.addEventListener('change', async () => {
      settings[key] = isBox ? input.checked : input.value.trim();
      await api.storage.local.set({ settings });
      document.getElementById('saved').textContent = 'Saved — applies to open YouTube tabs immediately (titles/thumbnails on new content).';
    });
  }
}

init();
