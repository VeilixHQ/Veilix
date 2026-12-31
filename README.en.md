<h1 align="center">
  <img src="veilix-frontend/public/vlx-black.svg" alt="Veilix" width="88">
  <br>
  Veilix
</h1>

<p align="center">
  <strong>One email alias per site. Your personal address stays private.</strong><br>
  No password, no archive of your emails, open source and hosted in Europe. The contact address is optional from the public beta.
</p>

<p align="center">
  <a href="https://veilix.fr/en?utm_source=github">veilix.fr</a> ·
  <a href="https://veilix.fr/en/pricing">Pricing</a> ·
  <a href="https://veilix.fr/en/transparency">Transparency</a> ·
  <a href="https://veilix.fr/en/security">Security</a> ·
  <a href="README.md">Français</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="AGPL-3.0 license" src="https://img.shields.io/badge/license-AGPL--3.0-0b1630"></a>
  <a href="https://github.com/VeilixHQ/Veilix/actions/workflows/tests.yml"><img alt="API tests" src="https://github.com/VeilixHQ/Veilix/actions/workflows/tests.yml/badge.svg"></a>
  <a href="https://github.com/VeilixHQ/Veilix/actions/workflows/frontend.yml"><img alt="Website tests" src="https://github.com/VeilixHQ/Veilix/actions/workflows/frontend.yml/badge.svg"></a>
</p>

## Overview

Veilix gives you a different address for every site you sign up to, for example `x7k2m9pl4q@alias.veilix.fr`. Emails sent to that alias are forwarded to your personal inbox, whose address is never shared with the site. If an alias gets spam or shows up in a data leak, you switch it off: your real address stays untouched.

Timeline: invite-only private beta since December 1, 2026, public beta open to everyone on January 5, 2027, official launch on February 1, 2027.

## Features

| | |
|---|---|
| **One-click aliases** | A random address per site, with a note to remember who uses it |
| **Inboxes** | Several confirmed destination addresses, one of them by default |
| **Email forwarding** | Attachments included |
| **Reply from the alias** | Reply without revealing your personal address, to authenticated senders (SPF, DKIM or DMARC) |
| **Sender blocking** | By address or whole domain, and from a link in emails from authenticated senders |
| **Switch-off from the email** | A link at the bottom of each message disables the alias, after confirmation |
| **Statistics** | Forwarded and blocked messages per alias, unusual sender flags |
| **PGP encryption** | Forwarded emails encrypted with your public key (PGP/MIME), subject and sender included if you wish (RFC 9788) |
| **API keys** | `vlx_…` tokens to manage your aliases programmatically, valid for 30, 90 or 365 days |
| **Browser extension** | Create, find and insert an alias in email fields, on 3 devices with Pro and 10 with the Launch pack (prototype, not yet published in the stores) |
| **Weekly report and export** | Activity summary and full export of your data as JSON |
| **Custom domains** | Up to 3 domains: aliases with the name you choose, catch-all, replies DKIM-signed by your domain, daily DNS check |

## Plans

All prices include all taxes. VAT not applicable, article 293 B of the French General Tax Code.

| Plan | Price | Includes |
|---|---|---|
| **Pro** | €4.50 per month or €36 per year (€3 per month) | 100 active aliases, 3 inboxes, reply from the alias |
| **Launch pack** | €49 per year, limited to 100 copies | Everything in Pro, unlimited aliases, 10 inboxes, PGP, API, custom domains (up to 3) and catch-all, price locked while subscribed |

14-day free trial, payment method required. There is no permanent free plan: Veilix is funded only by its subscribers.

## Privacy and security

- **No password.** Your browser creates a key. To get it back on another device, you pick a **passkey** (WebAuthn, PRF extension), a **recovery file** or a **12-word phrase** (BIP39), and can combine them. The server only keeps an encrypted blob it cannot open. There is no email-based recovery.
- **A contact address, optional from the public beta.** Requested during the private beta, the contact email address is only used to write to you about your account (beta, payment and contract, alerts about your domains, renewal of your key, security notices), is encrypted with the account key, is never used to sign in and is deleted with the account. The address entered to request an access code is kept separately, encrypted with a service key, until the account is deleted or, at the latest, until the beta phase ends.
- **One encryption key per account.** Destination addresses, the contact address, blocked senders, the senders you can reply to and the public PGP key are encrypted with AES-256-GCM using a key unique to each account. That key is itself encrypted by a master key that stays in **Scaleway Key Manager** (a French company, Paris): the server cannot export it.
- **Encrypted at rest, not "zero knowledge".** To forward your emails, the server must be able to read your destination address. A stolen copy of the database or of a backup is not enough to read addresses (the server's secrets are backed up separately, for a different key), but a compromised running server or a full image of its disk would be.
- **Relayed, never archived.** Before handing a message to Scaleway, the API keeps an encrypted copy so it can resend it: the copy is erased as soon as delivery is confirmed, after 10 minutes at most, and never goes into backups. A message that cannot be delivered right away, for example because the destination inbox temporarily refuses it, waits in Stalwart's queue, 2 days at most, and may then end up in an encrypted backup. Veilix keeps no subjects and no full list of messages; Scaleway, which delivers most of them, keeps its own sending log (sender, recipient, subject, status). The encrypted address of each authenticated sender is kept, with no date, so you can reply from the alias, along with an anti-duplicate fingerprint per message, erased within 3 days. To keep your exchanges in the same thread, the API also keeps, encrypted with the account key, the latest technical identifiers (`Message-ID`) of each exchange, 10 at most each way, and the date of its last message: they are erased 30 days after that message and are included in the account export.
- **No request logs.** The technical logs of the API and the website record errors and events such as a rejected message, with no content and no IP address, and mask email addresses; Stalwart only records its errors and sends no reports to third parties; to spot spam, it queries public blocklists over DNS about the IP address of the sending server, the domains of the sender and of the links, and at most one email address and one web address of the message; PostgreSQL logs neither queries nor their values. All these logs are erased after 7 days at most.
- **European hosting.** Website, API, database and mail server run on a **Hetzner** server (a German company) in Falkenstein, Germany, with encrypted backups (age) every hour to a Hetzner Storage Box in Helsinki, Finland. They are kept 7 days, plus 7 daily snapshots, so 15 days at most: deleted data disappears from the database immediately, then from the backups at most 15 days later. One exception: if the backup of a database keeps failing, its last valid copy, encrypted, is kept until backups resume. Emails are received by **Stalwart**, open source software self-hosted on that server, and sent through **Scaleway Transactional Email** (a French company, Paris), which keeps a sending log (sender, recipient, subject, date, status) as long as our sending domain is active there; messages to Microsoft inboxes and replies from a custom domain leave the server directly. Since December 13, 2026, Veilix no longer hands any email to a US provider. Payments go through Stripe, a US company.
- **Public code.** All the code of the service is in this repository: API, website, configuration of the server, the mail server and the backups. What stays outside the repository is the settings made in providers' consoles (Hetzner firewall, DNS, Scaleway) and our internal tools, which are outside the service.

### Report a vulnerability

Write to **security@veilix.fr** describing the issue and how to reproduce it, without making it public before it is fixed. Details on [veilix.fr/en/security](https://veilix.fr/en/security) and in [`security.txt`](veilix-frontend/public/.well-known/security.txt).

## Architecture

### How an email travels

<img src=".github/architecture/email-flow.png" alt="Email flow: the sender writes to the alias, Stalwart receives it on the Hetzner server, checks SPF, DKIM and DMARC, then hands it to the Veilix API over an internal network. The API forwards it through Stalwart and Scaleway Transactional Email to your inbox. Scaleway Key Manager decrypts the account key on demand." width="100%">

1. An email reaches `…@alias.veilix.fr` or your custom domain. Stalwart (`mx.veilix.fr`, port 25) rejects an unknown address as soon as the recipient is announced, checks SPF, DKIM and DMARC, filters spam, then hands the message to the API over SMTP on an internal Docker network, and clears it from its queue once it is delivered. A message that cannot be delivered right away waits in Stalwart's queue until it is, 2 days at most.
2. The API finds the alias, or creates it if the domain's catch-all is on, applies blocks and quotas, encrypts with PGP if asked, then sends the email through Stalwart, which DKIM-signs it and delivers it to your inbox through Scaleway Transactional Email. For a verified sender, the forwarded message comes from its reply address (`reply+…`): a plain “Reply”, from any mail app, comes back to Veilix.
3. When you reply, your message reaches a signed reply address (`reply+…`), then leaves under the alias's name: your contact only sees the alias. From a custom domain, the reply leaves the server directly, DKIM-signed with your domain's key.
4. Bounce notices come back through port 25 and only count if their signed token matches the failed recipient.

### Infrastructure

<img src=".github/architecture/infrastructure-en.png" alt="Your browser talks HTTPS to the Hetzner server in Falkenstein. Caddy serves veilix.fr (Next.js site) and api.veilix.fr (FastAPI API), with PostgreSQL; Stalwart receives emails on port 25. The master key is at Scaleway, encrypted backups on a Hetzner Storage Box, outgoing emails go through Scaleway Transactional Email." width="100%">

The website only displays the interface: your browser talks directly to the API, with the key it created. A single server runs two Docker stacks (production and staging) behind Caddy, plus one Stalwart instance shared by both, with a firewall that only accepts incoming web traffic (ports 80 and 443), incoming email (port 25) and ping, with SSH listening internally only, automatic weekly updates and an encrypted backup every hour, kept 15 days at most apart from the exception described above. Everything is described in [`deploy/`](deploy/README.md).

## Tech stack

| Part | Technologies |
|---|---|
| Website | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| API | Python 3.15, FastAPI, SQLAlchemy 2, Alembic |
| Database | PostgreSQL 18 |
| Encryption | `cryptography` (AES-256-GCM), Sequoia PGP (`pysequoia`), Scaleway Key Manager |
| Email | Stalwart (self-hosted), Scaleway Transactional Email |
| Hosting | Hetzner, Docker Compose, Caddy |

## Repository layout

```
Veilix/
├── Backend/                FastAPI API
│   ├── app/
│   │   ├── core/           configuration, encryption, security, limits
│   │   ├── models/         SQLAlchemy models
│   │   ├── routes/         HTTP endpoints
│   │   ├── schemas/        Pydantic schemas
│   │   └── services/       business logic (aliases, forwarding, PGP, domains…)
│   ├── migrations/         Alembic migrations
│   ├── scripts/            admin tools
│   └── tests/              pytest tests
├── veilix-frontend/        Next.js website
│   ├── app/                pages
│   ├── components/         components and design system
│   ├── lib/                API client, cryptography, FR and EN translations
│   └── tests/              Playwright tests
├── veilix-extension/       browser extension (Manifest V3, TypeScript)
├── deploy/                 production server: Docker stacks, Caddy, Stalwart mail server, backups, hardening
├── docker-compose.yml      local environment
└── LICENSE                 GNU AGPL-3.0
```

## Run Veilix locally

Requirements: [Docker](https://docs.docker.com/get-docker/) with Docker Compose.

```bash
git clone https://github.com/VeilixHQ/Veilix.git && cd Veilix
```

```bash
cp .env.example .env
```

Generate the secrets and paste them into `.env`: the first one in `ENCRYPTION_KEY`, the second one in `HMAC_SECRET`, the third one in `POSTGRES_PASSWORD`:

```bash
python3 -c "import base64, secrets; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())"
```

```bash
python3 -c "import secrets; print(secrets.token_hex(32))"
```

```bash
python3 -c "import secrets; print(secrets.token_hex(24))"
```

```bash
docker compose up -d --build
```

The website runs on `http://localhost:3000` and the API on `http://localhost:8000`, reachable from this machine only. The database and migrations are handled automatically. The local environment has no mail server: the interface and alias creation work, but no email is forwarded. Email is tested with the end-to-end test below.

Local containers are restricted as in production (dropped capabilities, memory without swap, process count, read-only website), but the API connects with the database superuser and exposes `/docs`: this file is not meant to host Veilix. For a server, follow [`deploy/README.md`](deploy/README.md) (in French).

## Tests

The API tests use a dedicated PostgreSQL database, set with `TEST_DATABASE_URL` (required), whose name must start with `veilix_test`:

```bash
cd Backend && TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/veilix_test python -m pytest -q
```

For the website:

```bash
cd veilix-frontend && npx tsc --noEmit && npm run lint && npm run build && npm test
```

For the browser extension (details in French in [`veilix-extension/README.md`](veilix-extension/README.md)):

```bash
cd veilix-extension && npm ci && npm run verifier
```

For email, with Docker: this test starts a real Stalwart, the API, a throwaway database and a fake relay, without sending anything outside. It checks forwarding, DKIM signing, rejection of unknown addresses, open relay and spoofing, the size limit and bounce handling.

```bash
./deploy/tests/stalwart_bout_en_bout.sh
```

On GitHub Actions, the API and email tests run on every push to `main` and every pull request; the website tests, on every push and every pull request that change `veilix-frontend/`; the extension tests, on every push and every pull request that change `veilix-extension/`.

## Configuration

The main API variables are in [`Backend/.env.example`](Backend/.env.example), and the production server ones in [`deploy/app/env.example`](deploy/app/env.example); the full list is in [`config.py`](Backend/app/core/config.py). The most useful ones:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `APP_ENV` | `development`, `test`, `staging` or `production`; `staging` and `production` turn on configuration checks at startup, and `production` requires the master key to live off the server |
| `DOMAIN`, `REPLY_DOMAIN` | Domain of the aliases and of the reply addresses |
| `STALWART_SMTP_HOST`, `STALWART_SMTP_PORT`, `STALWART_SMTP_USER`, `STALWART_SMTP_PASSWORD` | Sending through Stalwart (port 587 on its internal network) |
| `STALWART_INBOUND_SECRET`, `STALWART_INBOUND_PORT`, `STALWART_AUTHSERV_ID` | Internal reception: secret shared with Stalwart, port (2525) and the identifier whose SPF, DKIM and DMARC results the API trusts (`mx.veilix.fr`) |
| `SYSTEM_DOMAIN` | Domain of the service emails (`noreply@`, `bounces+` envelope), separate from the alias domain; empty: `DOMAIN` |
| `DIRECT_SEND_LIMIT_PER_HOUR` | Hourly cap on direct sending from the server, without the relay (300 by default); beyond it, the message is deferred |
| `DIRECT_RECIPIENT_DOMAINS`, `DIRECT_RECIPIENT_MX_SUFFIXES` | Recipients served directly rather than through the relay: domains (by default those of Outlook.com, Hotmail, Live and MSN) and MX suffixes (by default `olc.protection.outlook.com`), comma-separated |
| `ENCRYPTION_KEY` | Required in staging and production, whatever `KEK_PROVIDER` is. Master key when `KEK_PROVIDER=local`; otherwise, it is still used to open account keys wrapped locally (`local1:`) and to decrypt old v1 and v2 values when they are converted to per-account encryption |
| `KEK_PROVIDER` | Where the master key lives: `local`, `transit` (OpenBao or Vault) or `scaleway` (Scaleway Key Manager) |
| `HMAC_SECRET` | Signing secret for tokens and reply addresses |
| `FRONTEND_URL`, `CORS_ORIGINS` | Public address of the website |
| `WEBAUTHN_ORIGIN`, `WEBAUTHN_RP_ID` | Exact origin accepted in passkey assertions (defaults to `FRONTEND_URL`) and relying party ID (defaults to that origin's domain); keep it equal to the website's `NEXT_PUBLIC_WEBAUTHN_RP_ID` |
| `NEXT_PUBLIC_WEBAUTHN_RP_ID` | Website, at build time: passkey rpId (empty: the page's domain, `veilix.fr` in production) |
| `CLIENT_IP_HEADER` | Header carrying the real IP behind the proxy (`X-Real-IP` with Caddy) |
| `CUSTOM_DOMAINS_ENABLED` | Turns on custom domains (off by default, on in production) |
| `CUSTOM_DOMAINS_MX_HOST` | MX server custom domains must publish (defaults to `STALWART_AUTHSERV_ID`) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_*` | Payment through Stripe |

> Keep the master key somewhere safe: without it, stored addresses can no longer be read.

## Contributing

Bug reports and suggestions are welcome in the [issues](https://github.com/VeilixHQ/Veilix/issues). For a pull request, the API and website tests must pass, and visible texts must exist in French and English. For a security issue, write to security@veilix.fr instead of opening a public issue.

Like the project? A [star on GitHub](https://github.com/VeilixHQ/Veilix) helps other people find it.

## Contact

| Topic | Address |
|---|---|
| General questions | contact@veilix.fr |
| Support | support@veilix.fr |
| Security | security@veilix.fr |
| Legal, GDPR | legal@veilix.fr |
| Partnerships | partnership@veilix.fr |

## License

Veilix is released under the **GNU Affero General Public License v3.0** ([full text](LICENSE)). You may use, study, modify and redistribute this code. If you run a modified version of Veilix as an online service, you must publish its source code under the same license. The "Veilix" trademark and logo are not covered by this license.
