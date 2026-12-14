# OrbitalWatch

A lightweight, minimalist, dark-mode **Mission Control** web application that visualizes live security attacks from **CrowdSec** and **Fail2ban** — plus optional real-time **Caddy** HTTP access traffic — as animated arcs flying toward a configurable home location on an interactive 3D globe or 2D flat world map.

Built to sit cleanly behind a forward-auth reverse proxy (such as Authelia + Caddy) with zero built-in authentication, zero telemetry, and strictly read-only SQLite access.

![OrbitalWatch Mission Control UI](docs/screenshot.png)

---

## Features

- **Full-Bleed 3D Dark-Mode Globe & 2D Flat Map** — Switch seamlessly between a `globe.gl` (Three.js/WebGL) 3D globe and an offline `d3-geo` 2D flat world map with pan/zoom (`3D GLOBE` | `2D MAP`, persisted in `localStorage`).
- **Animations Toggle** — Toggle `Animations: ON / OFF` (persisted in `localStorage`, defaulting to `prefers-reduced-motion`) to switch between smooth auto-rotation, pulsing home rings, and moving arc dashes or static trajectories.
- **Real-Time SSE Streaming** — Pushes new CrowdSec alerts and Fail2ban bans over Server-Sent Events (`/api/stream`), plus dedicated Caddy traffic streaming (`/api/access/stream`).
- **Strictly Read-Only SQLite Access** — Opens CrowdSec and Fail2ban databases (`bans` and `bips` tables) with `file:<path>?mode=ro` and automatic `immutable=1` fallback if WAL sidecar files are inaccessible inside `:ro` mounts. Never writes to or locks host databases.
- **Live Access View (Caddy Traffic Mode)** — Optionally tails Caddy v2 JSON access logs (`CADDY_LOG_PATH`) from EOF with automatic inode/truncation rotation handling, filtering out LAN IPs and static assets, and color-coding traffic by HTTP status (`#00e676` 2xx/3xx, `#ffab00` 4xx, `#ff1744` 5xx).
- **Local-Only CrowdSec Filtering** — Automatically excludes `CAPI` / community blocklist bulk entries so only real hits against your host appear.
- **Flexible GeoIP Resolution** — Uses CrowdSec's built-in coordinates when present, resolves remaining public IPs via an optional local MaxMind/DB-IP `.mmdb` file, or falls back to a rate-limited `ip-api.com` lookup backed by an in-memory LRU cache. Private/LAN ranges are ignored.
- **Minimalist Floating HUD**:
  - **Top-Left:** Mode switcher (`THREATS` | `LIVE ACCESS` when enabled), live connection dot, and active counters.
  - **Top-Right:** Time-window selector (`1H`, `24H`, `7D`) & source toggles in Threats mode or dynamic **Host Filter** in Live Access mode, plus `3D GLOBE` / `2D MAP`, `Animations: ON / OFF`, and Home recenter button.
  - **Bottom-Left:** Collapsible live feed of recent threats or HTTP requests; clicking any entry focuses the 3D globe or 2D map on that origin.
- **Demo Mode (`DEMO_MODE=true`)** — Generates realistic simulated Threats and Live Access traffic from global hubs so you can preview both modes immediately without mounting live databases or logs.
- **Single Container** — Multi-stage Docker image bundling the compiled React frontend with FastAPI/Uvicorn on port `8080`, running as a non-root user.

---

## Quick Start (Demo Mode)

Test OrbitalWatch immediately without mounting CrowdSec or Fail2ban databases:

```bash
docker run --rm -p 8080:8080 \
  -e DEMO_MODE=true \
  -e HOME_LAT=53.75 \
  -e HOME_LON=-2.48 \
  -e HOME_LABEL="Home" \
  ghcr.io/ahmedpateldev/orbitalwatch:latest
```

Open [http://localhost:8080](http://localhost:8080).

---

## Production Deployment (Docker Compose)

1. Copy `.env.example` or edit `docker-compose.yml` with your home coordinates (`HOME_LAT`, `HOME_LON`) and host database paths.
2. Start the container:

```bash
docker compose up -d
```

### Example `docker-compose.yml`

```yaml
services:
  orbitalwatch:
    image: ghcr.io/ahmedpateldev/orbitalwatch:latest
    container_name: orbitalwatch
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      HOME_LAT: "53.75"
      HOME_LON: "-2.48"
      HOME_LABEL: "Home"
      CROWDSEC_DB_PATH: "/data/crowdsec/crowdsec.db"
      FAIL2BAN_DB_PATH: "/data/fail2ban/fail2ban.sqlite3"
      # CADDY_LOG_PATH: "/data/caddy/access.log"
      CADDY_TAIL_DEDUPE_SECONDS: "5"
      GEOIP_DB_PATH: "/data/geoip/GeoLite2-City.mmdb"
      POLL_INTERVAL: "5"
      MAX_ARCS: "100"
      DEMO_MODE: "false"
    volumes:
      - /var/lib/crowdsec/data/crowdsec.db:/data/crowdsec/crowdsec.db:ro
      - /var/lib/fail2ban/fail2ban.sqlite3:/data/fail2ban/fail2ban.sqlite3:ro
      # - /var/log/caddy/access.log:/data/caddy/access.log:ro
      # - /usr/share/GeoIP/GeoLite2-City.mmdb:/data/geoip/GeoLite2-City.mmdb:ro
    read_only: true
    tmpfs:
      - /tmp
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
```

> **Note on SQLite WAL files & permissions:** The container runs as non-root UID/GID `10001`. Ensure the mounted `.db` / `.sqlite3` files (and parent directories on the host) grant read access to that UID, or mount the parent directory `:ro` if CrowdSec/Fail2ban uses WAL mode (`-wal`/`-shm` files). If WAL files are not accessible, OrbitalWatch automatically falls back to `immutable=1` read-only mode.

---

## Reverse Proxy & Live Access Logging (Caddy + Authelia)

OrbitalWatch includes no authentication layer and is designed to sit behind forward auth. Because live updates use Server-Sent Events (`/api/stream` and `/api/access/stream`), ensure your proxy does not buffer responses.

To enable **Live Access View**, configure Caddy to emit JSON access logs to a file mounted read-only into OrbitalWatch (`CADDY_LOG_PATH=/data/caddy/access.log`):

```caddyfile
{
    log {
        output file /var/log/caddy/access.log {
            roll_size 50mb
            roll_keep 5
        }
        format json
    }
}

watch.example.com {
    forward_auth authelia:9091 {
        uri /api/authz/forward-auth
        copy_headers Remote-User Remote-Groups Remote-Email
    }

    reverse_proxy orbitalwatch:8080 {
        flush_interval -1
    }
}
```

---

## Configuration

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `HOME_LAT` | Yes* | `—` | Target latitude (`-90` to `90`) for incoming arcs. (*Defaults to `53.75` if `DEMO_MODE=true`.) |
| `HOME_LON` | Yes* | `—` | Target longitude (`-180` to `180`) for incoming arcs. (*Defaults to `-2.48` if `DEMO_MODE=true`.) |
| `HOME_LABEL` | No | `Home` | Label shown on the home target marker. |
| `CROWDSEC_DB_PATH` | No | `/data/crowdsec/crowdsec.db` | Path to CrowdSec SQLite database. Set to `""` to disable; skipped cleanly if missing. |
| `FAIL2BAN_DB_PATH` | No | `/data/fail2ban/fail2ban.sqlite3` | Path to Fail2ban SQLite database. Set to `""` to disable; skipped cleanly if missing. |
| `CADDY_LOG_PATH` | No | `—` | Optional path to Caddy v2 JSON access log file to enable Live Access View. |
| `CADDY_TAIL_DEDUPE_SECONDS` | No | `5` | Deduplicate repeated Caddy hits from the same `(ip, host)` within this window (seconds). |
| `GEOIP_DB_PATH` | No | `/data/geoip/GeoLite2-City.mmdb` | Optional MaxMind/DB-IP `.mmdb` path. Falls back to cached `ip-api.com` if missing. |
| `POLL_INTERVAL` | No | `5` | Seconds between read-only SQLite polls. |
| `MAX_ARCS` | No | `100` | Maximum simultaneous animated arcs rendered on the globe. |
| `DEMO_MODE` | No | `false` | Set `true` to generate synthetic CrowdSec and Fail2ban attacks without databases. |
| `LOG_LEVEL` | No | `INFO` | Backend logging level (`DEBUG`, `INFO`, `WARNING`, `ERROR`). |

---

## API Endpoints

- `GET /api/health` — Health check and source availability status.
- `GET /api/config` — Home coordinates, `max_arcs`, `demo_mode`, `access_enabled`, and active sources.
- `GET /api/events?window=24h&source=` — Historical attacks for `1h`, `24h`, or `7d` (optionally filtered by `crowdsec` or `fail2ban`).
- `GET /api/stream` — Server-Sent Events for threats (`event: connected`, `event: attack`, plus periodic `: keepalive` comments).
- `GET /api/access/recent?limit=100&host=` — Recent Caddy HTTP access events from the rolling 500-event ring buffer.
- `GET /api/access/stream` — Dedicated Server-Sent Events stream for live Caddy HTTP traffic (`event: connected`, `event: access`).

---

## Local Development

### Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate  # On Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements.txt

DEMO_MODE=true HOME_LAT=53.75 HOME_LON=-2.48 uvicorn app.main:app --reload --port 8080
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Vite serves the UI at `http://localhost:5173` and proxies `/api/*` requests (including `/api/stream`) to `http://localhost:8080`.

---

## License

[MIT](LICENSE)
