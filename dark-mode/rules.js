// Shared by dark.js (classic content script), popup and options.
// eslint-disable-next-line no-unused-vars
const DarkModeRules = {
  DEFAULTS: { enabled: true, sites: {} }, // sites: host -> 'always' | 'never'
  CACHE_LIMIT: 600,

  /** Most specific matching rule for a host, also matching parent domains. */
  ruleFor(sites, host) {
    const labels = host.split('.');
    for (let i = 0; i < labels.length - 1; i += 1) {
      const rule = sites[labels.slice(i).join('.')];
      if (rule) return rule;
    }
    return 'auto';
  },
};
