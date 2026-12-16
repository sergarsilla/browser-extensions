// Optional detection inputs that need network requests. Only run from the
// popup, and only when enabled in settings.

const DOH_URL = 'https://cloudflare-dns.com/dns-query';
const DNS_TYPES = { txt: 16, soa: 6, ns: 2, cname: 5, mx: 15 };
const TIMEOUT_MS = 6000;
const SCRIPT_LIMIT = 25;
const SCRIPT_BYTES = 600_000;
// Two-label public suffixes common enough to matter when guessing the apex.
const SECOND_LEVEL = /^(co|com|org|net|gov|ac|edu|gob|nom|ne|or)$/;

export function apexOf(hostname) {
  const labels = hostname.split('.');
  if (labels.length <= 2) return hostname;
  const keep = SECOND_LEVEL.test(labels.at(-2)) && labels.at(-1).length === 2 ? 3 : 2;
  return labels.slice(-keep).join('.');
}

async function fetchText(url, maxBytes) {
  const response = await fetch(url, { credentials: 'omit', cache: 'force-cache', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.text()).slice(0, maxBytes);
}

async function queryDns(name, type) {
  const response = await fetch(`${DOH_URL}?name=${encodeURIComponent(name)}&type=${type}`, {
    headers: { accept: 'application/dns-json' },
    credentials: 'omit',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await response.json();
  return (body.Answer ?? []).filter((a) => a.type === DNS_TYPES[type.toLowerCase()]).map((a) => a.data.replace(/^"|"$/g, '').replace(/" "/g, ''));
}

/** { txt: [...], soa: [...], ns: [...], cname: [...], mx: [...] } for the host and its apex. */
export async function dnsRecords(hostname) {
  const names = [...new Set([hostname, apexOf(hostname)])];
  const records = Object.fromEntries(Object.keys(DNS_TYPES).map((type) => [type, []]));
  await Promise.all(names.flatMap((name) => Object.keys(DNS_TYPES).map(async (type) => {
    try {
      records[type].push(...(await queryDns(name, type.toUpperCase())));
    } catch {
      // a failed record type just contributes nothing
    }
  })));
  for (const type of Object.keys(records)) records[type] = [...new Set(records[type])];
  return records;
}

/** Contents of the page's external scripts (mostly from the HTTP cache). */
export async function fetchScripts(sources) {
  const results = await Promise.allSettled(sources.slice(0, SCRIPT_LIMIT).map((src) => fetchText(src, SCRIPT_BYTES)));
  return results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
}

export async function fetchRobots(origin) {
  try {
    return await fetchText(`${origin}/robots.txt`, 100_000);
  } catch {
    return '';
  }
}

/** Fingerprint probe paths -> response body, for the ones that answer 2xx. */
export async function runProbes(origin, paths) {
  const probe = {};
  await Promise.all(paths.map(async (path) => {
    try {
      probe[path] = await fetchText(`${origin}${path}`, 100_000);
    } catch {
      // absent paths are the normal case
    }
  }));
  return probe;
}

export function robotsDisallows(robots) {
  return [...new Set(robots.split('\n')
    .map((line) => /^\s*disallow:\s*(\S+)/i.exec(line)?.[1])
    .filter(Boolean))].slice(0, 60);
}
