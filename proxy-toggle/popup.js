import { activate, api, control, deactivate, isFirefox, loadState, TYPES } from './proxy.js';

const $ = (id) => document.getElementById(id);
const IP_ECHO = 'https://api.ipify.org?format=json';

function privateWindowHint(message) {
  return isFirefox && /private/i.test(message)
    ? `${message} — allow the add-on in private windows: about:addons → Proxy Toggle → Run in Private Windows → Allow.`
    : message;
}

function item({ id, title, detail, color, selected, onSelect }) {
  const li = document.createElement('li');
  li.className = `item${selected ? ' selected' : ''}`;
  li.setAttribute('role', 'option');
  li.setAttribute('aria-selected', String(selected));
  li.dataset.id = id ?? '';
  const dot = document.createElement('span');
  dot.className = 'dot';
  dot.style.background = color ?? 'transparent';
  const text = document.createElement('span');
  text.className = 'text';
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = title;
  text.append(name);
  if (detail) {
    const sub = document.createElement('span');
    sub.className = 'detail';
    sub.textContent = detail;
    text.append(sub);
  }
  li.append(dot, text);
  li.addEventListener('click', onSelect);
  return li;
}

async function render() {
  const state = await loadState();
  const owner = await control();
  const active = owner === 'this' ? state.active : null;
  $('warning').hidden = owner !== 'other';
  $('warning').textContent = 'Another extension (e.g. FoxyProxy) or a policy controls the proxy setting. Disable it first.';

  const list = $('list');
  list.replaceChildren();
  const select = (id) => async () => {
    $('result').textContent = '';
    try {
      if (id) await activate(state, id);
      else await deactivate(state);
      await render();
    } catch (err) {
      $('result').textContent = privateWindowHint(err.message);
    }
  };
  list.append(item({ title: 'Off (direct / system)', selected: !active, onSelect: select(null) }));
  for (const proxy of state.proxies) {
    list.append(item({
      id: proxy.id,
      title: proxy.title,
      detail: `${TYPES[proxy.type]} ${proxy.host}:${proxy.port}`,
      color: proxy.color,
      selected: proxy.id === active,
      onSelect: select(proxy.id),
    }));
  }
}

$('manage').addEventListener('click', () => api.runtime.openOptionsPage());
$('check').addEventListener('click', async () => {
  $('result').textContent = 'Checking…';
  try {
    const response = await fetch(IP_ECHO, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) });
    const { ip } = await response.json();
    $('result').textContent = `Exit IP: ${ip}`;
  } catch (err) {
    $('result').textContent = `Request failed (${err.message}). Is the proxy running, and its CA trusted if it intercepts TLS?`;
  }
});

render();
