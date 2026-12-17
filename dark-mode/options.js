/* global DarkModeRules */
const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);

async function load() {
  const { settings } = await api.storage.local.get('settings');
  return { ...DarkModeRules.DEFAULTS, ...settings, sites: { ...settings?.sites } };
}

async function save(settings) {
  await api.storage.local.set({ settings });
  render();
}

async function render() {
  const settings = await load();
  const rows = Object.entries(settings.sites).sort(([a], [b]) => a.localeCompare(b)).map(([host, mode]) => {
    const tr = document.createElement('tr');
    const name = document.createElement('td');
    name.textContent = host;
    const rule = document.createElement('td');
    rule.textContent = mode === 'never' ? 'Never darken' : 'Always darken';
    const action = document.createElement('td');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove';
    remove.onclick = async () => {
      const next = await load();
      delete next.sites[host];
      save(next);
    };
    action.append(remove);
    tr.append(name, rule, action);
    return tr;
  });
  $('rules').replaceChildren(...rows);
  $('empty').hidden = rows.length > 0;
}

$('add').addEventListener('submit', async (event) => {
  event.preventDefault();
  const raw = $('new-host').value.trim().toLowerCase();
  let host = raw;
  try {
    host = new URL(raw.includes('://') ? raw : `https://${raw}`).hostname;
  } catch { /* keep raw */ }
  host = host.replace(/^www\./, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return;
  const settings = await load();
  settings.sites[host] = $('new-mode').value;
  $('new-host').value = '';
  save(settings);
});

render();
