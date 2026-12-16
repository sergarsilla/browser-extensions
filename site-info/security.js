// Passive checks over the main document's response headers and TLS details
// captured by the background script. Severity: 'bad' | 'warn' | 'good' | 'info'.

const LEAKY_HEADERS = [
  'server', 'x-powered-by', 'x-aspnet-version', 'x-aspnetmvc-version', 'x-generator',
  'x-runtime', 'x-version', 'x-backend-server', 'x-served-by', 'via', 'x-debug-token',
  'x-debug-token-link', 'x-drupal-cache', 'x-varnish', 'x-amz-cf-pop', 'x-cache',
];
const HALF_YEAR = 15552000;

/** headers: [{name, value}] as delivered by webRequest */
export function headerMap(headers = []) {
  const map = {};
  for (const { name, value } of headers) (map[name.toLowerCase()] ??= []).push(value ?? '');
  return map;
}

function directives(csp) {
  const result = {};
  for (const part of csp.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) result[name.toLowerCase()] = values;
  }
  return result;
}

export function checkHeaders(map, url) {
  const findings = [];
  const add = (severity, title, detail = '') => findings.push({ severity, title, detail });
  const one = (name) => map[name]?.[0];
  const https = url.startsWith('https:');

  const hsts = one('strict-transport-security');
  if (!https) add('bad', 'Served over plain HTTP');
  else if (!hsts) add('warn', 'No HSTS');
  else {
    const maxAge = Number(/max-age=(\d+)/i.exec(hsts)?.[1] ?? 0);
    add(maxAge >= HALF_YEAR ? 'good' : 'warn', `HSTS max-age=${maxAge}`, [
      /includesubdomains/i.test(hsts) && 'includeSubDomains', /preload/i.test(hsts) && 'preload',
    ].filter(Boolean).join(', '));
  }

  const csp = one('content-security-policy');
  const cspReportOnly = one('content-security-policy-report-only');
  if (!csp) add('warn', cspReportOnly ? 'CSP only in report-only mode' : 'No Content-Security-Policy');
  else {
    const d = directives(csp);
    const scriptSrc = d['script-src'] ?? d['default-src'] ?? [];
    const weak = ["'unsafe-inline'", "'unsafe-eval'", '*', 'data:', 'http:', 'https:'].filter((v) => scriptSrc.includes(v));
    const nonceOrHash = scriptSrc.some((v) => /^'(nonce|sha\d{3})-/.test(v));
    if (!scriptSrc.length) add('warn', 'CSP without script-src/default-src');
    else if (weak.length && !(weak.length === 1 && weak[0] === "'unsafe-inline'" && nonceOrHash)) add('warn', 'Weak CSP script-src', weak.join(' '));
    else add('good', 'CSP restricts scripts', nonceOrHash ? 'nonce/hash based' : '');
    if (!d['frame-ancestors'] && !one('x-frame-options')) add('warn', 'Clickjacking: no frame-ancestors / X-Frame-Options');
  }
  if (!csp && !one('x-frame-options')) add('warn', 'Clickjacking: no X-Frame-Options / frame-ancestors');

  if ((one('x-content-type-options') ?? '').toLowerCase() !== 'nosniff') add('warn', 'No X-Content-Type-Options: nosniff');
  if (!one('referrer-policy')) add('info', 'No Referrer-Policy (browser default applies)');
  if (!one('permissions-policy')) add('info', 'No Permissions-Policy');
  for (const name of ['cross-origin-opener-policy', 'cross-origin-resource-policy', 'cross-origin-embedder-policy']) {
    if (one(name)) add('info', `${name}: ${one(name)}`);
  }

  const acao = one('access-control-allow-origin');
  if (acao) {
    const credentials = (one('access-control-allow-credentials') ?? '').toLowerCase() === 'true';
    add(acao === '*' || credentials ? 'warn' : 'info', `CORS: Access-Control-Allow-Origin ${acao}`, credentials ? 'with credentials' : '');
  }

  for (const name of LEAKY_HEADERS) {
    if (map[name]) add(/\d/.test(map[name].join(' ')) ? 'warn' : 'info', `Discloses ${name}`, map[name].join(', '));
  }
  return findings;
}

export function checkCookies(map) {
  return (map['set-cookie'] ?? []).flatMap((line) => line.split('\n')).filter(Boolean).map((line) => {
    const [pair, ...attributes] = line.split(';').map((p) => p.trim());
    const name = pair.split('=')[0];
    const attrs = attributes.map((a) => a.toLowerCase());
    const missing = [
      !attrs.includes('secure') && 'Secure',
      !attrs.includes('httponly') && 'HttpOnly',
      !attrs.some((a) => a.startsWith('samesite')) && 'SameSite',
    ].filter(Boolean);
    return { name, missing, sameSite: attributes.find((a) => /^samesite/i.test(a))?.split('=')[1] ?? '' };
  });
}

/** Firefox-only webRequest.getSecurityInfo() result, reduced in background.js */
export function checkTls(tls) {
  if (!tls) return [];
  const findings = [];
  const add = (severity, title, detail = '') => findings.push({ severity, title, detail });
  if (tls.state !== 'secure') add('bad', `TLS state: ${tls.state}`, tls.errorMessage ?? '');
  add(/TLSv1\.[23]/.test(tls.protocol ?? '') ? 'good' : 'warn', tls.protocol ?? 'Unknown protocol', tls.cipher ?? '');
  if (tls.subject) add('info', 'Certificate', tls.subject);
  if (tls.issuer) add('info', 'Issuer', tls.issuer);
  if (tls.notAfter) {
    const days = Math.floor((tls.notAfter - Date.now()) / 86400000);
    add(days < 0 ? 'bad' : days < 14 ? 'warn' : 'good', `Certificate expires in ${days} days`, new Date(tls.notAfter).toISOString().slice(0, 10));
  }
  if (tls.weakness) add('warn', 'Weak cipher flagged by Firefox');
  if (tls.certificateTransparencyStatus && tls.certificateTransparencyStatus !== 'policy_compliant') {
    add('warn', 'Certificate Transparency', tls.certificateTransparencyStatus);
  }
  return findings;
}
