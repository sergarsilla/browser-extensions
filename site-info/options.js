import { getSettings, saveSettings } from './settings.js';

const api = globalThis.browser ?? globalThis.chrome;
const ALL_SITES = { origins: ['<all_urls>'] };
const $ = (id) => document.getElementById(id);

async function refreshPermission() {
  const granted = await api.permissions.contains(ALL_SITES);
  $('permission-state').textContent = granted ? 'granted' : 'not granted (flag inactive)';
  $('grant').disabled = granted;
  $('revoke').disabled = !granted;
}

async function init() {
  const settings = await getSettings();
  for (const key of Object.keys(settings)) {
    const box = $(key);
    if (!box) continue;
    box.checked = settings[key];
    box.addEventListener('change', async () => {
      await saveSettings({ ...(await getSettings()), [key]: box.checked });
      $('saved').textContent = 'Saved';
    });
  }
  $('grant').addEventListener('click', async () => {
    await api.permissions.request(ALL_SITES);
    await refreshPermission();
  });
  $('revoke').addEventListener('click', async () => {
    await api.permissions.remove(ALL_SITES);
    await refreshPermission();
  });
  await refreshPermission();
}

init();
