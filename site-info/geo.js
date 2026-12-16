// Offline IP -> country / CDN lookup over the tables built by
// tools/update-data.py. No network: this is what keeps the always-on flag free.

const api = globalThis.browser ?? globalThis.chrome;

const defaultLoader = {
  async binary(name) {
    return (await fetch(api.runtime.getURL(`data/${name}`))).arrayBuffer();
  },
  async json(name) {
    return (await fetch(api.runtime.getURL(`data/${name}`))).json();
  },
};

let loader = defaultLoader;
const tables = {};
let labels;

export function setLoader(custom) {
  loader = custom;
}

async function table(version) {
  tables[version] ??= loader.binary(`geo${version}.bin`).then((buffer) => {
    const count = new DataView(buffer).getUint32(0, true);
    const width = version === 4 ? 1 : 2;
    return {
      count,
      starts: new Uint32Array(buffer, 4, count * width),
      labels: new Uint16Array(buffer, 4 + count * width * 4, count),
    };
  });
  return tables[version];
}

function ipv4Key(ip) {
  return ip.split('.').reduce((acc, octet) => acc * 256 + Number(octet), 0);
}

// Upper 64 bits of an IPv6 address as [hi, lo] uint32 words.
function ipv6Key(ip) {
  let address = ip.toLowerCase().split('%')[0];
  if (address.includes('.')) {
    const v4 = address.slice(address.lastIndexOf(':') + 1);
    const n = ipv4Key(v4);
    address = `${address.slice(0, address.lastIndexOf(':') + 1)}${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, tail = ''] = address.split('::');
  const headParts = head ? head.split(':') : [];
  const tailParts = tail ? tail.split(':') : [];
  const groups = address.includes('::')
    ? [...headParts, ...Array(8 - headParts.length - tailParts.length).fill('0'), ...tailParts]
    : headParts;
  const g = groups.slice(0, 4).map((part) => parseInt(part || '0', 16));
  return [((g[0] << 16) | g[1]) >>> 0, ((g[2] << 16) | g[3]) >>> 0];
}

function search(t, version, key) {
  let lo = 0;
  let hi = t.count - 1;
  const compare = (i) => {
    if (version === 4) return t.starts[i] - key;
    const [khi, klo] = key;
    const shi = t.starts[i * 2];
    return shi !== khi ? shi - khi : t.starts[i * 2 + 1] - klo;
  };
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (compare(mid) <= 0) lo = mid;
    else hi = mid - 1;
  }
  return t.labels[lo];
}

/** @returns {Promise<{country?: string, cdn?: string}>} */
export async function lookupGeo(ip) {
  labels ??= await loader.json('geo-labels.json');
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  const address = mapped ? mapped[1] : ip;
  const version = address.includes(':') ? 6 : 4;
  const key = version === 4 ? ipv4Key(address) : ipv6Key(address);
  const label = labels[search(await table(version), version, key)] ?? '';
  if (label.startsWith('cdn:')) return { cdn: label.slice(4) };
  // DB-IP uses ZZ for reserved / unassigned space.
  return label && label !== 'ZZ' ? { country: label } : {};
}
