// Runs inside the page (MAIN world) only when the popup asks for it.
// Must stay self-contained: executeScript serialises the function source.

export function collectPage(queries, limits) {
  const cap = (value, max) => (value.length > max ? value.slice(0, max) : value);
  const unique = (values) => [...new Set(values)];

  const html = cap(document.documentElement.outerHTML, limits.html);
  const scripts = [...document.scripts];
  const scriptSrc = unique(scripts.map((s) => s.src).filter(Boolean));
  const inlineScripts = cap(scripts.filter((s) => !s.src).map((s) => s.textContent).join('\n'), limits.scripts);
  const css = cap([...document.querySelectorAll('style')].map((s) => s.textContent).join('\n'), limits.css);

  const meta = {};
  for (const tag of document.querySelectorAll('meta')) {
    const key = (tag.getAttribute('name') || tag.getAttribute('property') || tag.getAttribute('http-equiv') || '').toLowerCase();
    if (key) (meta[key] ??= []).push(tag.getAttribute('content') ?? '');
  }

  const cookies = {};
  for (const pair of document.cookie ? document.cookie.split('; ') : []) {
    const separator = pair.indexOf('=');
    cookies[pair.slice(0, separator).toLowerCase()] = pair.slice(separator + 1);
  }

  const js = {};
  for (const path of queries.js) {
    try {
      let value = window;
      for (const part of path.split('.')) {
        value = value?.[part];
        if (value === undefined) break;
      }
      if (value === undefined || value === null) continue;
      js[path] = typeof value === 'string' || typeof value === 'number' ? value : Boolean(value);
    } catch {
      // getters on some globals throw; treat as absent
    }
  }

  const dom = {};
  for (const spec of queries.dom) {
    let nodes;
    try {
      nodes = document.querySelectorAll(spec.selector);
    } catch {
      continue;
    }
    if (!nodes.length) continue;
    const found = { exists: true, attributes: {}, properties: {} };
    if (spec.text) found.text = cap(nodes[0].textContent.trim(), 2000);
    for (const name of spec.attributes) {
      const node = [...nodes].find((n) => n.hasAttribute(name));
      if (node) found.attributes[name] = node.getAttribute(name);
    }
    for (const name of spec.properties) {
      try {
        const node = [...nodes].find((n) => n[name] !== undefined);
        const value = node?.[name];
        if (value !== undefined) found.properties[name] = typeof value === 'object' ? Boolean(value) : value;
      } catch {
        // ignore hostile getters
      }
    }
    dom[spec.selector] = found;
  }

  const resources = performance.getEntriesByType('resource').map((e) => e.name);
  const hostOf = (url) => {
    try {
      return new URL(url, location.href).hostname;
    } catch {
      return '';
    }
  };
  const xhr = unique(resources.map(hostOf).filter(Boolean));

  // Recon: things worth a look when assessing a site.
  const comments = [];
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_COMMENT);
  while (walker.nextNode() && comments.length < limits.comments) {
    const text = walker.currentNode.textContent.trim();
    if (text.length > 3) comments.push(cap(text, 300));
  }
  const emails = unique(html.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi) ?? [])
    .filter((e) => !/\.(png|jpe?g|gif|svg|webp|css|js)$/i.test(e))
    .slice(0, 50);
  const linkedHosts = unique([
    ...resources,
    ...[...document.querySelectorAll('a[href], form[action], iframe[src]')].map((n) => n.href || n.action || n.src),
  ].map(hostOf).filter((h) => h && h !== location.hostname)).sort();
  const forms = [...document.forms].slice(0, 30).map((form) => ({
    action: form.getAttribute('action') ? form.action : '(same page)',
    method: (form.getAttribute('method') || 'get').toUpperCase(),
    password: Boolean(form.querySelector('input[type=password]')),
    hidden: [...form.querySelectorAll('input[type=hidden]')].map((i) => i.name).filter(Boolean).slice(0, 10),
  }));
  const sourceMaps = unique([...(html + inlineScripts).matchAll(/sourceMappingURL=([^\s'"*]+)/g)].map((m) => m[1])).slice(0, 20);
  const secretPatterns = {
    'AWS access key': /AKIA[0-9A-Z]{16}/g,
    'Google API key': /AIza[0-9A-Za-z_-]{35}/g,
    'GitHub token': /gh[pousr]_[0-9A-Za-z]{36,}/g,
    'Slack token': /xox[baprs]-[0-9A-Za-z-]{10,}/g,
    'Stripe live key': /[sr]k_live_[0-9A-Za-z]{20,}/g,
    'Private key block': /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
    JWT: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  };
  const secrets = [];
  for (const [label, regex] of Object.entries(secretPatterns)) {
    for (const match of unique((html + inlineScripts).match(regex) ?? []).slice(0, 5)) secrets.push({ label, value: match });
  }

  return {
    signals: {
      url: location.href,
      html,
      text: cap(document.body?.innerText ?? '', limits.text),
      css,
      scriptSrc,
      scripts: inlineScripts,
      xhr,
      meta,
      cookies,
      js,
      dom,
    },
    recon: { comments, emails, linkedHosts, forms, sourceMaps, secrets, generator: meta.generator ?? [] },
  };
}
