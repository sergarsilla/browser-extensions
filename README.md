# browser-extensions

Small, dependency-free browser extensions for Firefox (128+) and Chromium-based
browsers, built from one Manifest V3 codebase. Design rule: an extension should
cost nothing while you are not using it.

| Extension | Replaces | What it does | Idle cost |
|---|---|---|---|
| **Site Info** | Flagfox, Wappalyzer, IP Whois, Shodan | Server flag in the address bar (or a CDN icon); on click: IP, network owner, technologies with versions, security headers, TLS, cookies, recon shortcuts | One event per top-level navigation, no network |
| **Proxy Toggle** | FoxyProxy | HTTP / SOCKS4 / SOCKS5 profiles with colours, bypass list, FoxyProxy import, exit-IP check, `Alt+Shift+P` | None: sets the browser proxy setting, no request listener |
| **JSON Viewer** | JSONView | Formats raw JSON in the current tab on click or `Alt+Shift+J` | None |
| **YouTube Tweaks** | — | Original titles, thumbnails and audio instead of auto-translations and dubs, preferred subtitle languages, channels open on Videos, dark theme, no ambient mode, theater/miniplayer buttons or Shorts | Runs on youtube.com only |
| **Volume Boost** | — | Amplifies the current tab up to 6× | None until used |
| **Dark Mode** | Dark Reader | Darkens light sites, leaves natively dark ones alone, per-site Auto/Always/Never rules, `Alt+Shift+D` | One colour check per page load, then idle |

## Site Info

- **Flag.** Looked up in a bundled offline table (DB-IP Lite country data plus
  CDN ranges); no requests are made. Pages served from a CDN (Cloudflare,
  Akamai, Fastly, CloudFront, Google, Imperva, Sucuri, Bunny, CDN77, Gcore,
  DDoS-Guard, Qrator) show a cloud instead, since the origin is hidden.
  Firefox shows it inside the address bar; Chromium on the toolbar button.
- **Panel tabs**
  - **Overview:** connected IP, DNS resolution, AS, network/CIDR and
    registrant (RDAP), reverse DNS.
  - **Tech:** detection with the ~7,700 Wappalyzer-format fingerprints from
    webappanalyzer: headers, cookies, meta, scripts, JS globals, DOM, CSS,
    resource hosts, DNS records, external script contents, robots.txt,
    probe paths and certificate issuer. Shows versions where the
    fingerprint extracts them, with NVD, OSV and Exploit-DB links.
  - **Security:** HSTS, CSP, clickjacking, nosniff, CORS, version-leaking
    headers, cookie flags, raw headers; on Firefox also TLS protocol,
    cipher, certificate and expiry.
  - **Recon:** Shodan, RDAP, AbuseIPDB, crt.sh, VirusTotal, SecurityTrails,
    urlscan, Wayback, BuiltWith, search dorks, robots/security.txt; from the
    page: forms, HTML comments, e-mail addresses, source maps, third-party
    hosts, robots.txt disallows and possible leaked secrets.
- **Settings** (⚙ in the panel): always-on flag, TLS capture, online lookups
  (rdap.org, ipinfo.io), DNS fingerprints (Cloudflare DoH), fetching
  scripts/robots/probes. Revoking the all-sites permission silences the
  extension completely.

## Dark Mode

On each page load it samples the page's own background and text colours; if
the page is already dark (natively or through `prefers-color-scheme`) it does
nothing. Light pages are inverted with a single GPU filter on the root and
images, video and background pictures are inverted back, so they keep their
real colours. The verdict per site is cached so known light sites are dark
before the first paint. Rules per domain (also covering subdomains) are set
from the toolbar button or the options page.

## Proxy Toggle

Click a profile to use it, *Off* to go direct. The badge shows the active
profile's name and colour; the panel warns when another extension controls
the proxy. Firefox requires the add-on to be allowed in private windows to
change proxy settings. Per-URL rules and authenticated proxies are out of
scope: both need a per-request listener.

## Releases and updates

`.github/workflows/release.yml` signs every extension on AMO's *unlisted*
channel (signed, not listed) and publishes the `.xpi` as a GitHub release:

- **Push to `main`:** any extension whose `version` has no
  `<extension>-v<version>` release yet is signed and published.
- **Monthly:** Site Info data is regenerated with `tools/update-data.py`,
  its version bumped and published.
- Installed copies update themselves through `updates.json`.

Required repository secrets: `AMO_API_KEY`, `AMO_API_SECRET`
(<https://addons.mozilla.org/developers/addon/api/key/>).

## Install

- **Firefox:** open the `.xpi` of each extension from the
  [releases](../../releases) page. Later versions arrive automatically.
- **Chromium / Brave:** `chrome://extensions` → *Developer mode* →
  *Load unpacked* → the extension folder. Warnings about unknown keys
  (`browser_specific_settings`, `page_action`, `dns`, `webRequestBlocking`)
  are expected: they are Firefox-only and ignored.
- **Development:** Firefox `about:debugging` → *This Firefox* → *Load
  Temporary Add-on…* → the extension's `manifest.json`.

## Maintenance

- `tools/update-data.py` regenerates fingerprints, geo/CDN tables and flags
  (flags need `rsvg-convert` and ImageMagick; `--skip-flags` otherwise).
- `make-icons.sh` renders the SVG icons to PNG.

## License

GPL-3.0 (the bundled webappanalyzer fingerprints are GPL-3.0). Data sources
and their licences are listed in `site-info/data/NOTICE.md`.
