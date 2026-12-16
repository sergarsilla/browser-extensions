import {
  activate, control, DEFAULT_BYPASS, importFoxyProxy, loadState, newProxy, saveState, TYPES, validate,
} from './proxy.js';

const $ = (id) => document.getElementById(id);
let state;

function status(message, isError = false) {
  $('status').textContent = message;
  $('status').className = isError ? 'error' : '';
}

function field(tag, attributes, value) {
  const node = document.createElement(tag);
  Object.assign(node, attributes);
  if (value !== undefined) node.value = value;
  return node;
}

function proxyRow(proxy) {
  const row = document.createElement('div');
  row.className = 'proxy';
  row.dataset.id = proxy.id;
  const type = field('select', { className: 'type' });
  for (const [value, label] of Object.entries(TYPES)) type.append(new Option(label, value, false, value === proxy.type));
  const dnsLabel = document.createElement('label');
  dnsLabel.className = 'dns';
  const dns = field('input', { type: 'checkbox', className: 'proxy-dns', checked: proxy.proxyDNS });
  dnsLabel.append(dns, ' remote DNS');
  const remove = field('button', { type: 'button', className: 'delete', textContent: '✕', title: 'Delete' });
  remove.addEventListener('click', () => row.remove());
  row.append(
    field('input', { type: 'color', className: 'color' }, proxy.color),
    field('input', { type: 'text', className: 'title', placeholder: 'Burp' }, proxy.title),
    type,
    field('input', { type: 'text', className: 'host', spellcheck: false }, proxy.host),
    field('input', { type: 'number', className: 'port', min: 1, max: 65535 }, String(proxy.port)),
    dnsLabel,
    remove,
  );
  return row;
}

function render() {
  $('proxies').replaceChildren(...state.proxies.map(proxyRow));
  $('bypass').value = state.bypass;
}

function readForm() {
  const proxies = [...document.querySelectorAll('#proxies .proxy')].map((row) => ({
    id: row.dataset.id,
    color: row.querySelector('.color').value,
    title: row.querySelector('.title').value.trim(),
    type: row.querySelector('.type').value,
    host: row.querySelector('.host').value.trim(),
    port: Number(row.querySelector('.port').value),
    proxyDNS: row.querySelector('.proxy-dns').checked,
  }));
  return { ...state, proxies, bypass: $('bypass').value.trim() || DEFAULT_BYPASS };
}

async function save() {
  const next = readForm();
  for (const proxy of next.proxies) {
    const problem = validate(proxy);
    if (problem) {
      status(`${proxy.title || 'Untitled'}: ${problem}`, true);
      return;
    }
  }
  if (!next.proxies.some((p) => p.id === next.active)) next.active = null;
  if (!next.proxies.some((p) => p.id === next.last)) next.last = next.proxies[0]?.id ?? null;
  await saveState(next);
  // Re-apply so edits to the active proxy (or the bypass list) take effect now.
  if (next.active && (await control()) === 'this') await activate(next, next.active);
  state = await loadState();
  render();
  status('Saved.');
}

function pickFile(input) {
  return new Promise((resolve) => {
    input.onchange = async () => resolve(input.files[0] ? JSON.parse(await input.files[0].text()) : null);
    input.click();
  });
}

async function init() {
  state = await loadState();
  render();
  $('add').addEventListener('click', () => $('proxies').append(proxyRow(newProxy(document.querySelectorAll('#proxies .proxy').length))));
  $('save').addEventListener('click', () => save().catch((err) => status(err.message, true)));

  $('import-foxy').addEventListener('click', async () => {
    try {
      const imported = importFoxyProxy(await pickFile($('foxy-file')));
      if (!imported.proxies.length) throw new Error('No HTTP/SOCKS proxies found in that file.');
      state = { ...readForm(), proxies: [...readForm().proxies, ...imported.proxies] };
      if (imported.bypass) state.bypass = imported.bypass;
      render();
      status(`Imported ${imported.proxies.length} proxies${imported.skipped.length ? `, skipped ${imported.skipped.join(', ')} (PAC/HTTPS not supported)` : ''}. Review and Save.`);
    } catch (err) {
      status(`Import failed: ${err.message}`, true);
    }
  });

  $('export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(readForm(), null, 2)], { type: 'application/json' });
    const a = field('a', { href: URL.createObjectURL(blob), download: 'proxy-toggle-backup.json' });
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $('import-own').addEventListener('click', async () => {
    try {
      const backup = await pickFile($('own-file'));
      if (!Array.isArray(backup?.proxies)) throw new Error('Not a Proxy Toggle backup.');
      state = { ...state, proxies: backup.proxies, bypass: backup.bypass ?? DEFAULT_BYPASS };
      render();
      status('Backup loaded. Review and Save.');
    } catch (err) {
      status(`Import failed: ${err.message}`, true);
    }
  });
}

init();
