<h1 align="center">
  <img src="veilix-frontend/public/vlx-black.svg" alt="Veilix" width="88">
  <br>
  Veilix
</h1>

<p align="center">
  <strong>One email alias per site. Your personal address stays private.</strong><br>
  No password, no activity logs, open source and hosted in Europe. During the beta, a contact address is requested at sign-up.
</p>

<p align="center">
  <a href="https://veilix.fr/?utm_source=github">veilix.fr</a> ·
  <a href="https://veilix.fr/pricing">Pricing</a> ·
  <a href="https://veilix.fr/transparence">Transparency</a> ·
  <a href="https://veilix.fr/securite">Security</a> ·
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
| **Sender blocking** | By address or whole domain, and in one click from every forwarded email |
| **Switch-off from the email** | A link at the bottom of each message disables the alias, after confirmation |
| **Statistics** | Forwarded and blocked messages per alias, unusual sender flags |
| **PGP encryption** | Forwarded emails encrypted with your public key (PGP/MIME), subject and sender included if you wish (RFC 9788) |
| **API keys** | `vlx_…` tokens to manage your aliases programmatically |
| **Weekly report and export** | Activity summary and full export of your data as JSON |
| **Custom domains** | In progress: aliases on your own domain, catch-all, daily DNS check |

## Plans

All prices include all taxes. VAT not applicable, article 293 B of the French General Tax Code.

| Plan | Price | Includes |
|---|---|---|
| **Pro** | €4.50 per month or €36 per year | 100 active aliases, 3 inboxes, reply from the alias |
| **Launch pack** | €49 per year, limited to 100 copies | Everything in Pro, unlimited aliases, 10 inboxes, PGP, API, price locked while subscribed |

14-day free trial, payment method required. There is no permanent free plan: Veilix is funded only by its subscribers.

## Privacy and security

- **No password.** Your browser creates a key. To get it back on another device, you pick a **passkey** (WebAuthn, PRF extension), a **recovery file** or a **12-word phrase** (BIP39), and can combine them. The server only keeps an encrypted blob it cannot open. There is no email-based recovery.
- **A contact address during the beta.** During the beta, a contact email address is requested at sign-up. It is encrypted with the account key, is never used to sign in and is deleted with the account.
- **One encryption key per account.** Destination addresses, the contact address, blocked senders, contacts and the public PGP key are encrypted with AES-256-GCM using a key unique to each account. That key is itself encrypted by a master key that stays in **Scaleway Key Manager** (a French company, Paris): the server cannot export it.
- **Encrypted at rest, not "zero knowledge".** To forward your emails, the server must be able to read your destination address. A stolen copy of the database or of a backup is not enough to read addresses, but a compromised running server or a full image of its disk would be.
- **No content kept, no request logs.** Emails are forwarded, not stored. The server's technical logs contain no email address, no IP address and no content: they record errors and events such as a rejected message.
- **European hosting.** Website, API and database run on a **Hetzner** server (a German company) in Falkenstein, Germany, with encrypted backups every night to a Hetzner Storage Box in Helsinki, Finland. Emails still go through **Mailgun** (EU region), a US company subject to the CLOUD Act: sovereignty is therefore not complete, and replacing it is on the [roadmap](https://veilix.fr/feuille-de-route).
- **Public code.** Everything running in production is in this repository.

### Report a vulnerability

Write to **security@veilix.fr** describing the issue and how to reproduce it, without making it public before it is fixed. Details on [veilix.fr/securite](https://veilix.fr/securite) and in [`security.txt`](veilix-frontend/public/.well-known/security.txt).

## Architecture

### How an email travels

<img src=".github/architecture/email-flow.png" alt="Email flow: the sender writes to the alias, Mailgun passes it through a signed webhook to the Veilix API on the Hetzner server, which forwards it through Mailgun to your inbox. Scaleway Key Manager decrypts the account key on demand." width="100%">

1. An email reaches `…@alias.veilix.fr`. Mailgun passes it to the API (`POST /email/inbound`) with a verified signature.
2. The API finds the alias, applies blocks and quotas, encrypts with PGP if asked, then sends the email on to your inbox.
3. When you reply, the message goes back the same way and your contact only sees the alias.
4. Bounces and complaints come back through `POST /email/events`.

### Infrastructure

<img src=".github/architecture/infrastructure-en.png" alt="Your browser talks HTTPS to the Hetzner server. Caddy serves veilix.fr (Next.js site) and api.veilix.fr (FastAPI API), with PostgreSQL. The master key is at Scaleway, encrypted backups on a Hetzner Storage Box, emails go through Mailgun." width="100%">

The website only displays the interface: your browser talks directly to the API, with the key it created. A single server runs two Docker stacks (production and staging) behind Caddy, with a firewall that only accepts incoming web traffic (ports 80 and 443) and ping, with SSH listening internally only, automatic weekly updates and an encrypted backup every night. Everything is described in [`deploy/`](deploy/README.md).

## Tech stack

| Part | Technologies |
|---|---|
| Website | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| API | Python 3.12, FastAPI, SQLAlchemy 2, Alembic |
| Database | PostgreSQL 18 |
| Encryption | `cryptography` (AES-256-GCM), Sequoia PGP (`pysequoia`), Scaleway Key Manager |
| Email | Mailgun, EU region |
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
├── deploy/                 production server: Docker stacks, Caddy, backups, hardening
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

The website runs on `http://localhost:3000` and the API on `http://localhost:8000`, reachable from this machine only. The database and migrations are handled automatically. Without the Mailgun variables, the interface and alias creation work, but no email is forwarded.

## Tests

The API tests use a dedicated PostgreSQL database, set with `TEST_DATABASE_URL` (required), whose name must start with `veilix_test`:

```bash
cd Backend && TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/veilix_test python -m pytest -q
```

For the website:

```bash
cd veilix-frontend && npx tsc --noEmit && npm run lint && npm run build && npm test
```

Both suites run on GitHub Actions on every push to `main` and every pull request.

## Configuration

Every API variable is listed in [`Backend/.env.example`](Backend/.env.example), and the production server ones in [`deploy/app/env.example`](deploy/app/env.example). The main ones:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `APP_ENV` | `development`, `test`, `staging` or `production`; `staging` and `production` turn on configuration checks at startup, and `production` requires the master key to live off the server |
| `DOMAIN`, `REPLY_DOMAIN` | Domain of the aliases and of the reply addresses |
| `MAILGUN_API_KEY`, `MAILGUN_DOMAIN`, `MAILGUN_SIGNING_KEY`, `MAILGUN_API_URL` | Mailgun access (`https://api.eu.mailgun.net` for the EU region) |
| `ENCRYPTION_KEY` | Required in staging and production, whatever `KEK_PROVIDER` is. Master key when `KEK_PROVIDER=local`; otherwise, it is still used to open account keys wrapped locally (`local1:`) and to decrypt old v1 and v2 values when they are converted to per-account encryption |
| `KEK_PROVIDER` | Where the master key lives: `local`, `transit` (OpenBao or Vault) or `scaleway` (Scaleway Key Manager) |
| `HMAC_SECRET` | Signing secret for tokens and reply addresses |
| `FRONTEND_URL`, `CORS_ORIGINS` | Public address of the website |
| `CLIENT_IP_HEADER` | Header carrying the real IP behind the proxy (`X-Real-IP` with Caddy) |
| `CUSTOM_DOMAINS_ENABLED` | Turns on custom domains (off by default) |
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
