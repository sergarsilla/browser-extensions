# browser-extensions

Extensiones propias para Firefox (≥ 128) y Chromium/Brave con el mismo código
(Manifest V3). Criterio común: no gastar nada mientras no se usan.

| Extensión | Sustituye a | Qué hace | Coste en reposo |
|---|---|---|---|
| **Site Info** (icono azul, globo) | Flagfox, Wappalyzer, IP Whois, Shodan | Bandera del servidor en la barra de direcciones (o icono de CDN). Al pulsar: IP, red y titular, tecnologías con versión, cabeceras de seguridad, TLS, cookies, recon | Un evento por navegación de página, sin red. El análisis solo al abrir el panel |
| **Proxy Toggle** (icono morado, flechas) | FoxyProxy | Perfiles HTTP/SOCKS4/SOCKS5 con color, lista de exclusiones, importación de FoxyProxy, comprobación de IP de salida, `Alt+Shift+P` | Cero: fija el ajuste de proxy del navegador, sin escuchar peticiones |
| **JSON Viewer** (icono amarillo `{}`) | JSONView | Formatea el JSON crudo de la pestaña al pulsar o con `Alt+Shift+J` | Cero |
| **YouTube Tweaks** (icono rojo, play) | — | Títulos, miniaturas y audio originales (deshace traducciones y doblajes automáticos), subtítulos en tus idiomas, canales abren en Vídeos, modo oscuro, sin modo ambiente, botones de cine/miniplayer ni Shorts | Solo en youtube.com |
| **Volume Boost** (icono verde, altavoz) | — | Sube el volumen de la pestaña hasta ×6 | Cero hasta que mueves el deslizador |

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
- **Detección ampliada** (dos ajustes, activos por defecto, solo al abrir Tech/Recon):
  - registros DNS TXT/MX/NS/SOA/CNAME por DoH de Cloudflare: proveedores de
    correo, DNS y SaaS verificados.
  - contenido de hasta 25 JS externos, `robots.txt` y las rutas de prueba de
    las huellas.
  - Con eso cubre todos los tipos de huella de Wappalyzer.
- Las cabeceras y el TLS se capturan al navegar: en una pestaña abierta antes
  de instalar la extensión, recarga.

## Proxy Toggle

Un clic en un perfil lo activa y "Off" lo apaga. La insignia muestra el
nombre y el color del perfil activo. Si FoxyProxy (u otra extensión) controla
el proxy, el panel avisa: desactiva FoxyProxy antes. En Firefox hay que
permitirla en ventanas privadas (lo exige la API de proxy).

**No hace** reglas por patrón/URL ni proxies con usuario y contraseña. Las dos
cosas necesitan un listener por petición, justo lo que hace pesado a FoxyProxy.

## Publicación y actualizaciones (automático)

GitHub Actions (`.github/workflows/release.yml`) firma en AMO (canal
*unlisted*: firmado, no publicado) y publica cada `.xpi` como release:

- **Push a `main`:** publica toda extensión cuya `version` no tenga ya su
  release `<ext>-v<version>`. Para sacar una versión nueva, sube `version`
  en su `manifest.json`.
- **Día 2 de cada mes:** regenera las huellas y la base geo/CDN
  (`tools/update-data.py`), sube la versión de Site Info y la publica.
- **Firefox** consulta `updates.json` (en la rama por defecto) y se
  actualiza solo. Para eso el repo tiene que ser **público**: Firefox no
  puede leer un repo privado.

Secretos del repo: `AMO_API_KEY` y `AMO_API_SECRET`
(<https://addons.mozilla.org/developers/addon/api/key/>).

### Instalar en Firefox

Desde la página de Releases del repo, abre en Firefox cada `.xpi` y acepta.
Solo una vez por máquina: las siguientes versiones llegan solas.

Prueba local sin firmar (se borra al cerrar Firefox): `about:debugging` →
*This Firefox* → *Load Temporary Add-on…* → `manifest.json` de la extensión.

### Brave / Chromium

`brave://extensions` → *Developer mode* → *Load unpacked* → carpeta de la
extensión. Chromium avisa de claves que no conoce (`browser_specific_settings`,
`page_action`, `dns`, `webRequestBlocking`): son las de Firefox y las ignora.

## Mantenimiento manual (opcional)

- `tools/update-data.py`: regenera huellas, base geo/CDN y banderas (con
  banderas necesita `rsvg-convert` y `magick`).
- `make-icons.sh`: renderiza los iconos SVG a PNG.

## Licencia

GPL-3.0 (las huellas de webappanalyzer son GPL-3.0). Atribuciones de los
datos en `site-info/data/NOTICE.md`.
