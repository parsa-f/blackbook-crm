# BlackBook CRM

A production-grade, **offline-first B2B CRM**, **interactive product showroom**, **real-time team chat**, and **Android companion app** engineered for Persian RTL sales teams, backed by a **Streamable HTTP MCP Server with OAuth 2.1**.

> **Note:** This public repository is a sanitized portfolio showcase of the production system. All proprietary company records, customer data, phone numbers, internal domains, and credentials have been removed or replaced with safe placeholders.

---

## Key Capabilities

### 1. B2B Sales & Lead Pipeline
- **Multi-Stage Lead Management:** Active pipeline, shared lead pool, phonebook directory, duplicate detection radar, and multi-owner role-based access control (`admin` / sales agents).
- **Smart Persian Note Parser (`backend/app/ai_parser.py`):** Offline NLP parser extracting phone numbers, contacts, roles, cities/districts, domain tags, and relative Jalali/Persian follow-up dates, with optional OpenAI-compatible LLM enhancement.
- **Outreach & Follow-up Automation:** Power dialer modal, anti-ban message queuing, Excel/WhatsApp import pipelines, and Google Contacts two-way sync (`backend/app/google_sync.py`).

### 2. Interactive Product Showroom & Hot-Lead Click Radar
- **SSR Product Catalog & Engineering Calculator (`backend/app/catalog_web.py`):** Mobile-first dark/light showroom with dedicated product pages, quote basket, and technical sizing calculator.
- **Per-Customer Tracked Short Links:** Generates unique `/c/{code}` links per lead and logs opens, product views, calculator usage, and WhatsApp/call clicks directly into the customer's timeline and live radar panel.
- **PDF Catalog Image Extractor (`backend/app/catalog_pdf_extractor.py`):** Batch extraction and WebP optimization of product imagery from PDF catalogs using PyMuPDF.

### 3. Offline-First PWA & Native Android App (Capacitor 6)
- **Dual-Layer Offline Persistence:** IndexedDB caching (`offlineCache.js`) + optimistic mutation outbox (`interactionOutbox.js`) for seamless operation on unstable mobile networks.
- **Custom Native Android Plugins (`frontend/android/`):**
  - `AppUpdaterPlugin`: In-app signed APK downloader & installer.
  - `ChatNotifyPlugin`: High-importance native notification channels with custom vector icons.
  - `MessageCapturePlugin` & `MessageCaptureService`: Native notification capture & CRM sync.
  - `MessengerPlugin`: Deep-link messaging & auto-contact save.
- **Zero External CDN Dependencies:** Self-hosted Vazirmatn webfonts bundled directly into both the web build and APK.

### 4. Real-Time Private Team Chat
- WebSocket-powered 1-on-1 team messaging (`backend/app/team_chat.py`, `backend/app/realtime.py`) with read receipts, 50 MB file transfers, and IndexedDB message caching.

### 5. AI-Ready MCP Server (`mcp_server/`)
- **Streamable HTTP MCP Server** exposing read-only PostgreSQL CRM analytics (via a restricted `blackbook_ro` DB user with table/keyword denylists) and sandboxed deployment/diagnostic tools.
- **Full OAuth 2.1 Stack (`mcp_server/oauth.py`):** RFC 9728 Protected Resource Metadata, RFC 8414 Authorization Server Metadata, RFC 7591 Dynamic Client Registration, PKCE (`S256`), and refresh token rotation backed by SQLite.

---

## Architecture & Tech Stack

| Layer | Technologies |
|---|---|
| **Backend** | Python 3, FastAPI, SQLAlchemy, PostgreSQL 16, WebSockets, Scrypt + HMAC Token Auth, PyMuPDF, Pillow, OpenPyXL |
| **Frontend** | React, Vite, Tailwind CSS, IndexedDB, Service Worker (PWA), Self-Hosted Vazirmatn Fonts |
| **Mobile** | Capacitor 6, Custom Java Android Plugins, Automated GitHub Actions Signed APK CI/CD |
| **MCP / AI** | Python MCP SDK (Streamable HTTP), Starlette, OAuth 2.1 + PKCE, SQLite, Read-Only Postgres Analytics |
| **Infrastructure** | Docker, Docker Compose, Nginx (isolated showroom/CRM vhosts, rate-limiting, CSP headers) |

---

## Quick Start (Docker Compose)

1. **Configure environment variables:**
   ```bash
   cp .env.example .env
   # Edit .env and set strong values for POSTGRES_PASSWORD, APP_PASSWORD, and APP_SECRET_KEY
   ```

2. **Launch the stack:**
   ```bash
   docker compose up -d --build
   ```

3. **Access the services (default local port `48291`):**
   - **CRM Web App:** `localhost:48291`
   - **Public Showroom:** `localhost:48291/c`
   - **Health Check:** `localhost:48291/api/health`

---

## Security Highlights
- **Scrypt password hashing** with constant-time comparison and dummy-hash timing-attack mitigation.
- **IP & per-account brute-force rate limiting** at both Nginx (`limit_req`) and FastAPI layers.
- **Strict CSP & security headers** (`X-Frame-Options`, `nosniff`, `Referrer-Policy`) and isolated Nginx virtual hosts separating the public showroom from the CRM admin panel.
- **Sandboxed MCP execution** with strict path allowlists, sensitive-file blockers, and read-only SQL enforcement.

---

## License

Released under the [MIT License](LICENSE).
