// Injected on demand by popup.js. The value of the final expression is
// returned to the popup: 'rendered' | 'toggled' | 'no-json' | 'invalid-json'.
(() => {
  const ROOT_ID = 'jv-root';
  const ACTIVE_CLASS = 'jv-active';
  // Nodes deeper than this start collapsed and are only built when opened,
  // so huge documents stay cheap.
  const OPEN_DEPTH = 2;
  // Anti-JSON-hijacking prefixes some APIs prepend to responses.
  const XSSI_PREFIX = /^\s*(\)\]\}'?,?|while\s*\(1\);|for\s*\(;;\);)\s*/;

  if (document.getElementById(ROOT_ID)) {
    document.body.classList.toggle(ACTIVE_CLASS);
    return 'toggled';
  }

  const source = document.querySelector('body > pre');
  const text = source ? source.textContent : document.body?.innerText;
  if (!text || !/^\s*[[{"\d\-tfn)w]/.test(text)) return 'no-json';

  let data;
  try {
    data = JSON.parse(text.replace(XSSI_PREFIX, ''));
  } catch {
    return 'invalid-json';
  }

  const el = (tag, className, textContent) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (textContent !== undefined) node.textContent = textContent;
    return node;
  };

  const isContainer = (value) => value !== null && typeof value === 'object';

  const primitive = (value) => {
    if (value === null) return el('span', 'jv-null', 'null');
    if (typeof value === 'string') {
      const quoted = JSON.stringify(value);
      if (/^https?:\/\/\S+$/.test(value)) {
        const link = el('a', 'jv-str', quoted);
        link.href = value;
        link.rel = 'noopener noreferrer';
        return link;
      }
      return el('span', 'jv-str', quoted);
    }
    return el('span', typeof value === 'number' ? 'jv-num' : 'jv-bool', String(value));
  };

  const keyLabel = (key, isIndex) => {
    if (key === undefined) return null;
    return isIndex ? el('span', 'jv-index', `${key}: `) : el('span', 'jv-key', `${JSON.stringify(key)}: `);
  };

  function buildChildren(value, depth, container) {
    const isArray = Array.isArray(value);
    const entries = isArray ? value.map((v, i) => [i, v]) : Object.entries(value);
    for (const [key, child] of entries) {
      container.append(node(child, key, depth + 1, isArray));
    }
  }

  function node(value, key, depth, isIndex = false) {
    if (!isContainer(value)) {
      const row = el('div', 'jv-row');
      const label = keyLabel(key, isIndex);
      if (label) row.append(label);
      row.append(primitive(value));
      return row;
    }

    const isArray = Array.isArray(value);
    const size = isArray ? value.length : Object.keys(value).length;
    if (size === 0) {
      const row = el('div', 'jv-row');
      const label = keyLabel(key, isIndex);
      if (label) row.append(label);
      row.append(el('span', 'jv-bracket', isArray ? '[]' : '{}'));
      return row;
    }
    const details = el('details', 'jv-row');
    const summary = el('summary');
    const label = keyLabel(key, isIndex);
    if (label) summary.append(label);
    summary.append(
      el('span', 'jv-bracket', isArray ? '[' : '{'),
      el('span', 'jv-meta', size === 1 ? (isArray ? ' 1 item ' : ' 1 key ') : ` ${size} ${isArray ? 'items' : 'keys'} `),
      el('span', 'jv-bracket', isArray ? ']' : '}'),
    );
    details.append(summary);

    const children = el('div', 'jv-children');
    details.append(children);
    let built = false;
    const ensureBuilt = () => {
      if (built) return;
      built = true;
      buildChildren(value, depth, children);
    };
    details.addEventListener('toggle', () => details.open && ensureBuilt());
    details.jvEnsureBuilt = ensureBuilt;

    if (depth < OPEN_DEPTH) {
      ensureBuilt();
      details.open = true;
    }
    return details;
  }

  const root = el('div');
  root.id = ROOT_ID;

  const toolbar = el('div', 'jv-toolbar');
  const button = (label, onClick) => {
    const b = el('button', null, label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    toolbar.append(b);
  };
  const tree = el('div', 'jv-tree');

  button('Expand all', () => {
    // Building is lazy, so expanding repeats until no closed node is left.
    let closed;
    while ((closed = tree.querySelectorAll('details:not([open])')).length) {
      for (const d of closed) {
        d.jvEnsureBuilt?.();
        d.open = true;
      }
    }
  });
  button('Collapse all', () => {
    for (const d of tree.querySelectorAll('details[open]')) d.open = false;
    tree.firstElementChild?.setAttribute('open', '');
  });
  button('Raw', () => document.body.classList.remove(ACTIVE_CLASS));

  tree.append(node(data, undefined, 0));
  root.append(toolbar, tree);
  document.body.append(root);
  document.body.classList.add(ACTIVE_CLASS);
  return 'rendered';
})();
