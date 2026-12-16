# browser-extensions

Extensiones propias para Firefox (≥ 128) y Chromium/Brave con el mismo código
(Manifest V3). Criterio común: no gastar nada mientras no se usan.

| Extensión | Sustituye a | Qué hace | Coste en reposo |
|---|---|---|---|
| **Site Info** (icono azul, globo) | Flagfox, Wappalyzer, IP Whois, Shodan | Bandera del servidor en la barra de direcciones (o icono de CDN). Al pulsar: IP, red y titular, tecnologías con versión, cabeceras de seguridad, TLS, cookies, recon | Un evento por navegación de página, sin red. El análisis solo al abrir el panel |
| **Proxy Toggle** (icono morado, flechas) | FoxyProxy | Perfiles HTTP/SOCKS4/SOCKS5 con color, lista de exclusiones, importación de FoxyProxy, comprobación de IP de salida, `Alt+Shift+P` | Cero: fija el ajuste de proxy del navegador, sin escuchar peticiones |
| **JSON Viewer** (icono amarillo `{}`) | JSONView | Formatea el JSON crudo de la pestaña al pulsar o con `Alt+Shift+J` | Cero |

## Site Info

- **Bandera.** Sale de una base offline incluida (DB-IP Lite + rangos de CDN).
  No hace peticiones. Si la IP es de un CDN (Cloudflare, Akamai, Fastly,
  CloudFront, Google, Imperva, Sucuri, Bunny, CDN77, Gcore, DDoS-Guard,
  Qrator), muestra una nube en lugar de la bandera, porque el servidor real
  está detrás. En Firefox aparece dentro de la barra de direcciones; en
  Chromium, en el botón de la barra de herramientas.
- **Pestañas del panel:**
  - **Overview:** IP real de la conexión, resolución DNS, AS, red/CIDR y titular (RDAP), rDNS.
  - **Tech:** detección con las ~7.700 huellas de webappanalyzer (formato
    Wappalyzer): cabeceras, cookies, meta, scripts, variables JS, DOM, CSS y
    hosts de recursos. Muestra la versión cuando la huella la extrae, con
    enlaces a NVD, OSV y Exploit-DB.
  - **Security:** HSTS, CSP, clickjacking, nosniff, CORS, cabeceras que
    filtran versiones, flags de cookies, cabeceras en crudo. En Firefox
    también TLS: protocolo, cifrado, certificado y caducidad.
  - **Recon:** Shodan, RDAP, AbuseIPDB, crt.sh, VirusTotal, SecurityTrails,
    urlscan, Wayback, BuiltWith, dorks y robots/security.txt. De la página:
    formularios, comentarios HTML, emails, source maps, hosts de terceros y
    posibles secretos (claves AWS/Google/GitHub/Slack/Stripe, JWT).
- **Ajustes** (⚙ en el panel):
  - Bandera siempre visible sí/no.
  - Captura TLS sí/no.
  - Consultas online sí/no. Envían la IP a rdap.org e ipinfo.io solo al abrir el panel.
  - Revocar el acceso a todos los sitios la silencia por completo.
- **No cubierto:** las huellas de Wappalyzer de tipo `dns` (registros TXT/MX),
  `scripts` externos (descargar y leer cada JS) y `probe` (peticiones activas).
  Por eso puede detectar algo menos que Wappalyzer en algunas webs.
- Las cabeceras y el TLS se capturan al navegar: en una pestaña abierta antes
  de instalar la extensión, recarga.

## Proxy Toggle

Un clic en un perfil lo activa y "Off" lo apaga. La insignia muestra el
nombre y el color del perfil activo. Si FoxyProxy (u otra extensión) controla
el proxy, el panel avisa: desactiva FoxyProxy antes. En Firefox hay que
permitirla en ventanas privadas (lo exige la API de proxy).

**No hace** reglas por patrón/URL ni proxies con usuario y contraseña. Las dos
cosas necesitan un listener por petición, justo lo que hace pesado a FoxyProxy.

## Instalación

### Firefox (permanente: requiere firma)

Firefox estable solo instala para siempre extensiones firmadas por Mozilla.
El canal *unlisted* las firma sin publicarlas.

1. Credenciales (una vez): <https://addons.mozilla.org/developers/addon/api/key/>.
2. `export WEB_EXT_API_KEY='user:…' WEB_EXT_API_SECRET='…'`
3. `./sign-firefox.sh site-info proxy-toggle json-viewer` → `.xpi` firmados en `dist/`.
4. Firefox → `about:addons` → engranaje → *Install Add-on From File…* → cada `.xpi`.

Para cambiar una extensión ya firmada, sube `version` en su `manifest.json`
y vuelve a firmar.

Prueba rápida sin firmar (se borra al cerrar Firefox): `about:debugging` →
*This Firefox* → *Load Temporary Add-on…* → `manifest.json` de la extensión.

### Brave / Chromium

`brave://extensions` → *Developer mode* → *Load unpacked* → carpeta de la
extensión. Tras un `git pull`, pulsa el botón de recargar de la tarjeta.
Chromium avisa de claves que no conoce (`browser_specific_settings`,
`page_action`, `dns`, `webRequestBlocking`): son las de Firefox y las ignora.

## Mantenimiento

- `tools/update-data.py`: regenera huellas, base geo/CDN y banderas. Una
  vez al mes; después, subir `version` de Site Info y volver a firmar.
- `make-icons.sh`: renderiza los iconos SVG a PNG.

## Licencia

GPL-3.0 (las huellas de webappanalyzer son GPL-3.0). Atribuciones de los
datos en `site-info/data/NOTICE.md`.
