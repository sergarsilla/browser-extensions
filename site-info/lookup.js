// Network lookups and pure helpers, kept free of extension APIs so they can be
// tested with plain Node.

const RDAP_URL = 'https://rdap.org/ip/';
const GEO_URL = 'https://ipinfo.io/';
const DOH_URL = 'https://cloudflare-dns.com/dns-query';
const TIMEOUT_MS = 6000;

const PRIVATE_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16],
];

function ipv4ToInt(ip) {
  return ip.split('.').reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

export function isIPv4(value) {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(value);
}

export function isIPv6(value) {
  return value.includes(':');
}

export function isPrivateIP(ip) {
  if (isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    return PRIVATE_V4.some(([base, bits]) => (n >>> (32 - bits)) === (ipv4ToInt(base) >>> (32 - bits)));
  }
  const v6 = ip.toLowerCase();
  return v6 === '::1' || v6 === '::' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
}

export function flagEmoji(countryCode) {
  if (!/^[A-Za-z]{2}$/.test(countryCode ?? '')) return '';
  return String.fromCodePoint(...[...countryCode.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

// IPs go into URL paths unencoded (RDAP rejects %3A), so only allow IP characters.
function safeIP(ip) {
  if (!/^[0-9a-fA-F:.]+$/.test(ip)) throw new Error(`Not an IP address: ${ip}`);
  return ip;
}

export function preferredIP(addresses) {
  return addresses.find(isIPv4) ?? addresses[0];
}

async function getJSON(url, headers = {}) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS), credentials: 'omit' });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).host}`);
  return response.json();
}

export async function resolveViaDoH(hostname) {
  const query = (type) =>
    getJSON(`${DOH_URL}?name=${encodeURIComponent(hostname)}&type=${type}`, { accept: 'application/dns-json' })
      .then((r) => (r.Answer ?? []).filter((a) => a.type === (type === 'A' ? 1 : 28)).map((a) => a.data))
      .catch(() => []);
  const [v4, v6] = await Promise.all([query('A'), query('AAAA')]);
  return [...v4, ...v6];
}

function registrantName(entities = []) {
  for (const entity of entities) {
    if (entity.roles?.includes('registrant')) {
      const fn = entity.vcardArray?.[1]?.find((field) => field[0] === 'fn');
      if (fn) return fn[3];
    }
    const nested = registrantName(entity.entities);
    if (nested) return nested;
  }
  return undefined;
}

export function parseRdap(rdap) {
  const cidrs = (rdap.cidr0_cidrs ?? []).map((c) => `${c.v4prefix ?? c.v6prefix}/${c.length}`);
  return {
    network: rdap.name,
    handle: rdap.handle,
    cidr: cidrs.join(', ') || [rdap.startAddress, rdap.endAddress].filter(Boolean).join(' – '),
    country: rdap.country,
    registrant: registrantName(rdap.entities),
  };
}

export function parseGeo(geo) {
  const [asn, ...orgParts] = (geo.org ?? '').split(' ');
  return {
    country: geo.country,
    place: [geo.city, geo.region].filter(Boolean).join(', '),
    asn: asn?.startsWith('AS') ? asn : undefined,
    org: asn?.startsWith('AS') ? orgParts.join(' ') : geo.org,
    reverseDns: geo.hostname,
  };
}

export async function lookupIP(ip) {
  const [rdap, geo] = await Promise.allSettled([
    getJSON(RDAP_URL + safeIP(ip), { accept: 'application/rdap+json' }).then(parseRdap),
    getJSON(`${GEO_URL}${safeIP(ip)}/json`).then(parseGeo),
  ]);
  return {
    rdap: rdap.status === 'fulfilled' ? rdap.value : { error: rdap.reason.message },
    geo: geo.status === 'fulfilled' ? geo.value : { error: geo.reason.message },
  };
}

const enc = encodeURIComponent;

/** Grouped recon shortcuts; nothing is requested until the user clicks one. */
export function reconLinks(hostname, ip, origin) {
  const groups = [];
  const isName = hostname && !isIPv4(hostname) && !isIPv6(hostname);
  if (ip && !isPrivateIP(ip)) {
    groups.push(['IP', [
      ['Shodan', `https://www.shodan.io/host/${safeIP(ip)}`],
      ['RDAP', RDAP_URL + safeIP(ip)],
      ['ipinfo', `https://ipinfo.io/${safeIP(ip)}`],
      ['AbuseIPDB', `https://www.abuseipdb.com/check/${safeIP(ip)}`],
    ]]);
  }
  if (isName) {
    groups.push(['Domain', [
      ['crt.sh', `https://crt.sh/?q=${enc(`%.${hostname.replace(/^www\./, '')}`)}`],
      ['VirusTotal', `https://www.virustotal.com/gui/domain/${enc(hostname)}`],
      ['SecurityTrails', `https://securitytrails.com/domain/${enc(hostname)}/dns`],
      ['urlscan', `https://urlscan.io/search/#domain:${enc(hostname)}`],
      ['Wayback URLs', `https://web.archive.org/web/*/${enc(hostname)}/*`],
      ['BuiltWith', `https://builtwith.com/${enc(hostname)}`],
    ]]);
    const site = `site:${hostname.replace(/^www\./, '')}`;
    const google = (q) => `https://www.google.com/search?q=${enc(q)}`;
    groups.push(['Dorks', [
      ['Subdomains', google(`${site} -www`)],
      ['Files', google(`${site} ext:pdf OR ext:doc OR ext:xls OR ext:sql OR ext:log OR ext:bak OR ext:env`)],
      ['Login/admin', google(`${site} inurl:login OR inurl:admin OR inurl:signin`)],
      ['GitHub code', `https://github.com/search?type=code&q=${enc(`"${hostname}"`)}`],
    ]]);
  }
  if (origin) {
    groups.push(['Files', [
      ['robots.txt', `${origin}/robots.txt`],
      ['security.txt', `${origin}/.well-known/security.txt`],
      ['sitemap.xml', `${origin}/sitemap.xml`],
    ]]);
  }
  return groups;
}

/** Where to look for known vulnerabilities of a detected technology. */
export function vulnLinks(name, version) {
  const query = version ? `${name} ${version}` : name;
  return [
    ['NVD', `https://nvd.nist.gov/products/cpe/search/results?namingFormat=2.3&keyword=${enc(query)}`],
    ['OSV', `https://osv.dev/list?q=${enc(name)}`],
    ['Exploit-DB', `https://www.exploit-db.com/search?q=${enc(name)}`],
  ];
}
