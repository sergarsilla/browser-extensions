import { lookupGeo } from './geo.js';
import {
  isIPv4, isIPv6, isPrivateIP, lookupIP, preferredIP, reconLinks, resolveViaDoH, vulnLinks,
} from './lookup.js';
import { checkCookies, checkHeaders, checkTls, headerMap } from './security.js';
import { getSettings } from './settings.js';
import { analyze, compile, pageQueries } from './tech/engine.js';
import { collectPage } from './tech/collect.js';
import { dnsRecords, fetchRobots, fetchScripts, robotsDisallows, runProbes } from './tech/extras.js';

const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
const COLLECT_LIMITS = { html: 1_500_000, scripts: 1_000_000, css: 300_000, text: 200_000, comments: 40 };

// ---------- tiny DOM helpers (textContent only: page data is untrusted) ----------
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function link(label, href) {
  const a = el('a', null, label);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function row(panel, label, value, { copy = false } = {}) {
  if (!value) return;
  const line = el('div', 'row');
  line.append(el('span', 'label', label), el('span', 'value', value));
  if (copy) {
    const button = el('button', 'copy', '⧉');
    button.type = 'button';
    button.title = 'Copy';
    button.addEventListener('click', async () => {
      await navigator.clipboard.writeText(value);
      button.textContent = '✓';
    });
    line.append(button);
  }
  panel.append(line);
}

function heading(panel, text) {
  panel.append(el('h3', null, text));
}

function note(panel, text) {
  panel.append(el('p', 'note', text));
}

function finding(panel, { severity, title, detail }) {
  const line = el('div', `finding ${severity}`);
  const body = el('div');
  body.append(el('div', null, title));
  if (detail) body.append(el('div', 'detail', detail));
  line.append(el('span', 'dot'), body);
  panel.append(line);
}

function list(panel, items) {
  const ul = el('ul', 'list');
  for (const item of items) ul.append(item instanceof Node ? item : el('li', null, item));
  panel.append(ul);
}

// ---------- context ----------
const context = {};

async function loadContext() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  context.tab = tab;
  try {
    context.url = new URL(tab.url);
  } catch {
    context.url = null;
  }
  context.web = Boolean(context.url && ['http:', 'https:'].includes(context.url.protocol));
  context.host = context.web ? context.url.hostname.replace(/^\[|\]$/g, '') : '';
  const stored = await api.storage.session.get([`tab:${tab.id}`, `tls:${tab.id}`]);
  const record = stored[`tab:${tab.id}`];
  context.record = record?.host === context.host ? record : null;
  const tls = stored[`tls:${tab.id}`];
  context.tls = tls && new URL(tls.url).hostname === context.host ? tls : null;
  context.settings = await getSettings();
}

async function resolveAddresses() {
  const { host, record } = context;
  if (isIPv4(host) || isIPv6(host)) return { addresses: [host], via: 'literal IP' };
  const connected = record?.ip ? [record.ip] : [];
  if (api.dns?.resolve) {
    try {
      const { addresses } = await api.dns.resolve(host);
      return { addresses: [...new Set([...connected, ...addresses])], via: 'browser resolver' };
    } catch {
      // fall through to what webRequest saw
    }
  }
  if (connected.length) return { addresses: connected, via: 'connection' };
  if (!context.settings.online) return { addresses: [], via: 'offline mode' };
  return { addresses: await resolveViaDoH(host), via: 'public DoH (may differ from the browser)' };
}

// ---------- header ----------
function setHeader({ icon, title, subtitle }) {
  if (icon) $('flag').src = icon;
  $('host').textContent = title;
  $('subtitle').textContent = subtitle ?? '';
}

// ---------- overview ----------
async function renderOverview() {
  const panel = $('overview');
  const { addresses, via } = await context.resolved;
  const ip = await context.ipReady;
  row(panel, 'Connected to', context.record?.ip, { copy: true });
  row(panel, 'Resolves to', addresses.join('\n'), { copy: true });
  row(panel, 'Resolved by', via);
  if (context.record) {
    row(panel, 'Status', `${context.record.statusCode}${context.record.fromCache ? ' (cache)' : ''}`);
  }

  if (!ip) {
    setHeader({ title: context.host, subtitle: 'No address found' });
    return;
  }
  if (isPrivateIP(ip)) {
    setHeader({ icon: 'icons/state/private-32.png', title: context.host, subtitle: `Private / local · ${ip}` });
    return;
  }

  const geo = await lookupGeo(ip);
  if (geo.cdn) {
    setHeader({
      icon: `icons/state/${geo.cdn === 'Cloudflare' ? 'cdn-cloudflare' : 'cdn'}-32.png`,
      title: context.host,
      subtitle: `${geo.cdn} edge (origin hidden) · ${ip}`,
    });
    row(panel, 'CDN', `${geo.cdn} (origin hidden)`);
  } else {
    setHeader({
      icon: geo.country ? `icons/flags/${geo.country.toLowerCase()}-32.png` : undefined,
      title: context.host,
      subtitle: `${geo.country ? new Intl.DisplayNames(['en'], { type: 'region' }).of(geo.country) : 'Unknown location'} · ${ip}`,
    });
  }

  if (!context.settings.online) {
    note(panel, 'Online lookups disabled in settings.');
    return;
  }
  const loading = el('p', 'note', 'Looking up network owner…');
  panel.append(loading);
  const { rdap, geo: online } = await lookupIP(ip);
  loading.remove();
  row(panel, 'Location', [online.place, online.country].filter(Boolean).join(', '));
  row(panel, 'AS', [online.asn, online.org].filter(Boolean).join(' '));
  row(panel, 'Network', [rdap.network, rdap.cidr].filter(Boolean).join('  '));
  row(panel, 'Registrant', rdap.registrant);
  row(panel, 'Reverse DNS', online.reverseDns);
  row(panel, 'Errors', [rdap.error && `RDAP: ${rdap.error}`, online.error && `ipinfo: ${online.error}`].filter(Boolean).join('\n'));
}

// ---------- page collection (shared by Tech and Recon) ----------
let collected;
let compiledTechs;

async function loadTechnologies() {
  const [technologies, categories] = await Promise.all(
    ['technologies.json', 'categories.json'].map((name) => fetch(`data/${name}`).then((r) => r.json())),
  );
  return { compiled: compile(technologies), categories };
}

function collect() {
  collected ??= (async () => {
    compiledTechs = await loadTechnologies();
    const [injection] = await api.scripting.executeScript({
      target: { tabId: context.tab.id },
      world: 'MAIN',
      func: collectPage,
      args: [pageQueries(compiledTechs.compiled), COLLECT_LIMITS],
    });
    if (!injection?.result) throw new Error(injection?.error?.message ?? 'no result from page');
    return injection.result;
  })();
  return collected;
}

// Network-backed detection inputs, shared by the Tech and Recon tabs.
let extrasPromise;
function extras(page) {
  extrasPromise ??= (async () => {
    const { dnsLookups, fetchResources } = context.settings;
    const origin = context.url.origin;
    const queries = pageQueries(compiledTechs.compiled);
    const [dns, scripts, robots, probe] = await Promise.all([
      dnsLookups ? dnsRecords(context.host) : null,
      fetchResources ? fetchScripts(page.signals.scriptSrc) : [],
      fetchResources ? fetchRobots(origin) : '',
      fetchResources ? runProbes(origin, queries.probes) : {},
    ]);
    return { dns, scripts, robots, probe };
  })();
  return extrasPromise;
}

function headerSignals() {
  const map = headerMap(context.record?.headers);
  const cookies = {};
  for (const line of (map['set-cookie'] ?? []).flatMap((v) => v.split('\n'))) {
    const pair = line.split(';')[0];
    const separator = pair.indexOf('=');
    if (separator > 0) cookies[pair.slice(0, separator).trim().toLowerCase()] = pair.slice(separator + 1);
  }
  return { headers: map, cookies };
}

// ---------- tech ----------
async function renderTech() {
  const panel = $('tech');
  const status = el('p', 'note', 'Analysing page…');
  panel.append(status);
  let page;
  try {
    page = await collect();
  } catch (err) {
    status.textContent = `Cannot analyse this page: ${err.message}`;
    return;
  }
  status.textContent = 'Fetching DNS / scripts…';
  const extra = await extras(page);
  const fromHeaders = headerSignals();
  const signals = {
    ...page.signals,
    scripts: [page.signals.scripts, ...extra.scripts],
    robots: extra.robots,
    probe: extra.probe,
    dns: extra.dns ?? {},
    certIssuer: context.tls?.issuer ?? '',
    headers: fromHeaders.headers,
    cookies: { ...fromHeaders.cookies, ...page.signals.cookies },
  };
  const started = performance.now();
  const results = analyze(compiledTechs.compiled, signals, compiledTechs.categories);
  const sources = [
    extra.dns && 'DNS',
    extra.scripts.length && `${extra.scripts.length} scripts`,
    extra.robots && 'robots.txt',
    Object.keys(extra.probe).length && 'probes',
  ].filter(Boolean);
  status.textContent = `${results.length} technologies · ${Math.round(performance.now() - started)} ms`
    + (sources.length ? ` · +${sources.join(', ')}` : '')
    + (context.record ? '' : ' · reload the page to include response headers');

  let currentCategory;
  for (const tech of results) {
    const category = tech.categories[0] ?? 'Other';
    if (category !== currentCategory) {
      heading(panel, category);
      currentCategory = category;
    }
    const item = el('div', 'tech');
    const name = el('span', 'tech-name', tech.name);
    if (tech.confidence < 100) name.append(el('span', 'confidence', ` ${tech.confidence}%`));
    item.append(name, el('span', 'tech-version', tech.version));
    const links = el('div', 'tech-links');
    if (tech.website) links.append(link('site', tech.website));
    for (const [label, href] of vulnLinks(tech.name, tech.version)) links.append(link(label, href));
    item.append(links);
    panel.append(item);
  }
}

// ---------- security ----------
function renderSecurity() {
  const panel = $('security');
  if (!context.record) {
    note(panel, context.settings.flag
      ? 'No response captured for this page yet: reload it (headers are recorded per navigation).'
      : 'Header capture is off (always-on mode disabled in settings).');
  } else {
    const map = headerMap(context.record.headers);
    heading(panel, 'Response headers');
    for (const item of checkHeaders(map, context.record.url)) finding(panel, item);
    const cookies = checkCookies(map);
    if (cookies.length) {
      heading(panel, 'Cookies set by this page');
      for (const cookie of cookies) {
        finding(panel, {
          severity: cookie.missing.length ? 'warn' : 'good',
          title: cookie.name,
          detail: cookie.missing.length ? `missing ${cookie.missing.join(', ')}` : `SameSite=${cookie.sameSite}`,
        });
      }
    }
  }
  if (context.tls) {
    heading(panel, 'TLS');
    for (const item of checkTls(context.tls)) finding(panel, item);
  } else if (context.url?.protocol === 'https:' && api.runtime.getBrowserInfo) {
    note(panel, 'No TLS details captured yet: reload the page.');
  }
  if (context.record?.headers?.length) {
    heading(panel, 'Raw headers');
    list(panel, context.record.headers.map(({ name, value }) => `${name}: ${value}`));
  }
}

// ---------- recon ----------
async function renderRecon() {
  const panel = $('recon');
  for (const [title, links] of reconLinks(context.host, await context.ipReady, context.url.origin)) {
    heading(panel, title);
    const box = el('div', 'links');
    for (const [label, href] of links) box.append(link(label, href));
    panel.append(box);
  }
  const status = el('p', 'note', 'Reading page…');
  panel.append(status);
  let page;
  try {
    page = await collect();
  } catch (err) {
    status.textContent = `Cannot read this page: ${err.message}`;
    return;
  }
  status.remove();
  const { recon } = page;
  if (recon.secrets.length) {
    heading(panel, 'Possible secrets (verify)');
    list(panel, recon.secrets.map(({ label, value }) => el('li', 'secret', `${label}: ${value}`)));
  }
  if (recon.generator.length) {
    heading(panel, 'Generator');
    list(panel, recon.generator);
  }
  if (recon.forms.length) {
    heading(panel, `Forms (${recon.forms.length})`);
    list(panel, recon.forms.map((f) => `${f.method} ${f.action}${f.password ? '  [password]' : ''}${f.hidden.length ? `  hidden: ${f.hidden.join(', ')}` : ''}`));
  }
  const { robots } = await extras(page);
  const disallowed = robots ? robotsDisallows(robots) : [];
  if (disallowed.length) {
    heading(panel, `robots.txt Disallow (${disallowed.length})`);
    list(panel, disallowed.map((path) => {
      const li = el('li');
      li.append(link(path, new URL(path, context.url.origin).href));
      return li;
    }));
  }
  if (recon.sourceMaps.length) {
    heading(panel, 'Source maps');
    list(panel, recon.sourceMaps);
  }
  if (recon.comments.length) {
    heading(panel, `HTML comments (${recon.comments.length})`);
    list(panel, recon.comments);
  }
  if (recon.emails.length) {
    heading(panel, 'E-mail addresses');
    list(panel, recon.emails);
  }
  if (recon.linkedHosts.length) {
    heading(panel, `Third-party hosts (${recon.linkedHosts.length})`);
    list(panel, recon.linkedHosts);
  }
}

// ---------- tabs ----------
const rendered = new Set(['overview']);
const renderers = { tech: renderTech, security: renderSecurity, recon: renderRecon };

function selectTab(name) {
  for (const button of document.querySelectorAll('.tabs button')) button.classList.toggle('active', button.dataset.tab === name);
  for (const panel of document.querySelectorAll('.panel')) panel.classList.toggle('active', panel.id === name);
  if (!rendered.has(name)) {
    rendered.add(name);
    renderers[name]?.();
  }
}

async function main() {
  $('settings').addEventListener('click', () => api.runtime.openOptionsPage());
  await loadContext();
  if (!context.web) {
    setHeader({ title: 'Not a web page', subtitle: context.url?.protocol ?? '' });
    document.querySelector('.tabs').hidden = true;
    return;
  }
  setHeader({ title: context.host, subtitle: 'Resolving…' });
  for (const button of document.querySelectorAll('.tabs button')) {
    button.addEventListener('click', () => selectTab(button.dataset.tab));
  }
  const { lastTab } = await api.storage.local.get('lastTab');
  document.querySelector('.tabs').addEventListener('click', (event) => {
    const tab = event.target.dataset?.tab;
    if (tab) api.storage.local.set({ lastTab: tab });
  });
  context.resolved = resolveAddresses();
  context.ipReady = context.resolved.then(({ addresses }) => context.record?.ip ?? preferredIP(addresses));
  renderOverview();
  if (lastTab && lastTab !== 'overview') selectTab(lastTab);
}

main();
