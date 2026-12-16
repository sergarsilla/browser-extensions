# Bundled data

| File | Source | Licence |
|---|---|---|
| `technologies.json`, `categories.json` | [enthec/webappanalyzer](https://github.com/enthec/webappanalyzer) (Wappalyzer-format fingerprints, fields trimmed) | GPL-3.0 |
| `geo4.bin`, `geo6.bin`, `geo-labels.json` (countries) | [DB-IP IP to Country Lite](https://db-ip.com/db/download/ip-to-country-lite) | CC BY 4.0 — "IP Geolocation by DB-IP" |
| `geo4.bin`, `geo6.bin` (CDN ranges) | [iptoasn.com](https://iptoasn.com) ASN data; AWS `ip-ranges.json` for CloudFront | PDDL 1.0 / AWS public data |
| `../icons/flags/*.png` | [lipis/flag-icons](https://github.com/lipis/flag-icons), rendered to PNG | MIT |

Regenerate everything with `tools/update-data.py` (see its header).
