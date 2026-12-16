// Technology detection over webappanalyzer fingerprints (Wappalyzer format).
// Pure functions: the popup feeds it signals collected from the page and the
// stored response headers. See https://github.com/enthec/webappanalyzer.

const PATTERN_TYPES_STRING = ['url', 'html', 'text', 'css', 'scriptSrc', 'scripts', 'xhr', 'certIssuer', 'robots'];
const PATTERN_TYPES_KEYED = ['headers', 'cookies', 'meta', 'js', 'dns', 'probe'];
// JS globals and probe paths are case-sensitive; the rest are matched lower-cased.
const CASE_SENSITIVE_KEYS = new Set(['js', 'probe']);
const MAX_CONFIDENCE = 100;

const toArray = (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);

/** "regex\;version:\1\;confidence:50" -> { regex, version, confidence } */
export function parsePattern(raw) {
  const [source, ...attributes] = String(raw).split('\\;');
  const pattern = { regex: null, version: '', confidence: MAX_CONFIDENCE };
  for (const attribute of attributes) {
    const separator = attribute.indexOf(':');
    const key = attribute.slice(0, separator);
    const value = attribute.slice(separator + 1);
    if (key === 'version') pattern.version = value;
    if (key === 'confidence') pattern.confidence = Number(value) || 0;
  }
  try {
    pattern.regex = new RegExp(source, 'i');
  } catch {
    pattern.regex = null; // a few upstream patterns use syntax JS rejects
  }
  return pattern;
}

export function resolveVersion(template, match) {
  if (!template) return '';
  let resolved = template;
  match.forEach((group, index) => {
    const ternary = new RegExp(`\\\\${index}\\?([^:]+):(.*)$`).exec(resolved);
    if (ternary) resolved = resolved.replace(ternary[0], group ? ternary[1] : ternary[2]);
    resolved = resolved.replace(new RegExp(`\\\\${index}`, 'g'), group ?? '');
  });
  return resolved.trim();
}

function compileTech(name, tech) {
  const compiled = { name, cats: tech.cats ?? [], website: tech.website, cpe: tech.cpe };
  for (const type of PATTERN_TYPES_STRING) {
    if (tech[type] !== undefined) compiled[type] = toArray(tech[type]).map(parsePattern);
  }
  for (const type of PATTERN_TYPES_KEYED) {
    if (!tech[type]) continue;
    compiled[type] = Object.entries(tech[type]).map(([key, value]) => ({
      key: CASE_SENSITIVE_KEYS.has(type) ? key : key.toLowerCase(),
      patterns: toArray(value).map(parsePattern),
    }));
  }
  if (tech.dom) {
    const dom = typeof tech.dom === 'string' || Array.isArray(tech.dom)
      ? toArray(tech.dom).map((selector) => ({ selector, exists: parsePattern('') }))
      : Object.entries(tech.dom).map(([selector, spec]) => ({
        selector,
        exists: spec.exists !== undefined ? parsePattern(spec.exists) : null,
        text: spec.text !== undefined ? parsePattern(spec.text) : null,
        attributes: Object.entries(spec.attributes ?? {}).map(([key, value]) => ({ key, pattern: parsePattern(value) })),
        properties: Object.entries(spec.properties ?? {}).map(([key, value]) => ({ key, pattern: parsePattern(value) })),
      }));
    compiled.dom = dom;
  }
  compiled.implies = toArray(tech.implies).map((raw) => {
    const [implied, ...rest] = raw.split('\\;');
    const confidence = rest.find((r) => r.startsWith('confidence:'));
    return { name: implied, confidence: confidence ? Number(confidence.slice(11)) : MAX_CONFIDENCE };
  });
  compiled.excludes = toArray(tech.excludes);
  compiled.requires = toArray(tech.requires);
  compiled.requiresCategory = toArray(tech.requiresCategory).map(Number);
  return compiled;
}

export function compile(technologies) {
  return Object.entries(technologies).map(([name, tech]) => compileTech(name, tech));
}

/** What the page collector has to evaluate: JS globals and DOM selectors. */
export function pageQueries(compiled) {
  const js = new Set();
  const dom = new Map();
  for (const tech of compiled) {
    for (const { key } of tech.js ?? []) js.add(key);
    for (const spec of tech.dom ?? []) {
      const entry = dom.get(spec.selector) ?? { selector: spec.selector, text: false, attributes: new Set(), properties: new Set() };
      if (spec.text) entry.text = true;
      for (const { key } of spec.attributes ?? []) entry.attributes.add(key);
      for (const { key } of spec.properties ?? []) entry.properties.add(key);
      dom.set(spec.selector, entry);
    }
  }
  const probes = new Set();
  for (const tech of compiled) for (const { key } of tech.probe ?? []) probes.add(key);
  return {
    probes: [...probes],
    js: [...js],
    dom: [...dom.values()].map((d) => ({ ...d, attributes: [...d.attributes], properties: [...d.properties] })),
  };
}

function matchValue(pattern, value, hit) {
  if (!pattern?.regex || value === undefined || value === null) return;
  const match = pattern.regex.exec(String(value));
  if (match) hit(pattern.confidence, resolveVersion(pattern.version, match));
}

function evaluate(tech, signals, hit) {
  for (const type of PATTERN_TYPES_STRING) {
    const values = toArray(signals[type]);
    for (const pattern of tech[type] ?? []) {
      for (const value of values) matchValue(pattern, value, hit);
    }
  }
  for (const type of PATTERN_TYPES_KEYED) {
    const source = signals[type] ?? {};
    for (const { key, patterns } of tech[type] ?? []) {
      if (!(key in source)) continue;
      for (const value of toArray(source[key])) {
        for (const pattern of patterns) matchValue(pattern, value, hit);
      }
    }
  }
  for (const spec of tech.dom ?? []) {
    const found = signals.dom?.[spec.selector];
    if (!found?.exists) continue;
    if (spec.exists) matchValue(spec.exists, '', hit);
    if (spec.text) matchValue(spec.text, found.text, hit);
    for (const { key, pattern } of spec.attributes ?? []) matchValue(pattern, found.attributes?.[key], hit);
    for (const { key, pattern } of spec.properties ?? []) matchValue(pattern, found.properties?.[key], hit);
  }
}

function compareVersions(a, b) {
  const pa = a.split(/[.-]/).map((p) => parseInt(p, 10) || 0);
  const pb = b.split(/[.-]/).map((p) => parseInt(p, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return a.length - b.length;
}

/**
 * @param compiled  output of compile()
 * @param signals   { url, html, text, css, scriptSrc[], scripts, xhr[], certIssuer, robots,
 *                    headers{}, cookies{}, meta{}, js{}, dom{}, dns{txt:[]...}, probe{path: body} }
 * @param categories id -> name
 * @returns [{ name, version, confidence, categories[], website, cpe }]
 */
export function analyze(compiled, signals, categories = {}) {
  const byName = new Map(compiled.map((tech) => [tech.name, tech]));
  const detected = new Map();

  const record = (tech, confidence, version) => {
    const entry = detected.get(tech.name) ?? { tech, confidence: 0, versions: new Set() };
    entry.confidence = Math.min(MAX_CONFIDENCE, entry.confidence + confidence);
    if (version) entry.versions.add(version);
    detected.set(tech.name, entry);
  };

  const run = (techs) => {
    for (const tech of techs) evaluate(tech, signals, (confidence, version) => record(tech, confidence, version));
  };

  run(compiled.filter((t) => !t.requires.length && !t.requiresCategory.length));

  // Fingerprints that only make sense on top of another technology.
  const pending = compiled.filter((t) => t.requires.length || t.requiresCategory.length);
  for (let round = 0; round < 3; round += 1) {
    const detectedCats = new Set([...detected.values()].flatMap((d) => d.tech.cats));
    const ready = pending.filter((t) => !detected.has(t.name)
      && t.requires.every((r) => detected.has(r))
      && t.requiresCategory.every((c) => detectedCats.has(c)));
    const before = detected.size;
    run(ready);
    if (detected.size === before) break;
  }

  // Implied technologies, transitively.
  const queue = [...detected.values()];
  while (queue.length) {
    const { tech, confidence } = queue.shift();
    for (const implied of tech.implies) {
      const target = byName.get(implied.name);
      if (!target || detected.has(target.name)) continue;
      record(target, Math.min(confidence, implied.confidence), '');
      queue.push(detected.get(target.name));
    }
  }

  for (const { tech } of [...detected.values()]) {
    for (const excluded of tech.excludes) detected.delete(excluded);
  }

  return [...detected.values()]
    .map(({ tech, confidence, versions }) => ({
      name: tech.name,
      version: [...versions].sort(compareVersions).pop() ?? '',
      confidence,
      categories: tech.cats.map((id) => categories[id] ?? String(id)),
      website: tech.website,
      cpe: tech.cpe,
    }))
    .sort((a, b) => a.categories[0]?.localeCompare(b.categories[0] ?? '') || a.name.localeCompare(b.name));
}
