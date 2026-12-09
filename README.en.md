<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="veilix-frontend/public/vlx-white.svg">
    <img src="veilix-frontend/public/vlx-black.svg" alt="Veilix" width="96">
  </picture>
  <br>
  Veilix
</h1>

<p align="center">
  <strong>Anonymous, secure email aliases that protect your personal email address.</strong><br>
  No activity logs, no password, open source and hosted in Europe.
</p>

<p align="center">
  <a href="https://veilix.fr">veilix.fr</a> ·
  <a href="https://veilix.fr/alias-email-anonyme">Anonymous email aliases</a> ·
  <a href="https://veilix.fr/transparence">Transparency</a> ·
  <a href="https://veilix.fr/securite">Security</a> ·
  <a href="LICENSE">AGPL-3.0 license</a>
</p>

<p align="center"><a href="README.md">Version française</a></p>

<p align="center">
  <a href="LICENSE"><img alt="License AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-7c3aed"></a>
  <a href="https://github.com/VeilixHQ/Veilix/actions/workflows/tests.yml"><img alt="Tests" src="https://github.com/VeilixHQ/Veilix/actions/workflows/tests.yml/badge.svg"></a>
  <a href="https://github.com/VeilixHQ/Veilix/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/VeilixHQ/Veilix?style=flat&color=7c3aed"></a>
</p>

---

> ⭐ **Find Veilix useful?** A [star on GitHub](https://github.com/VeilixHQ/Veilix) helps others discover an open source email alias service hosted in Europe.

## Overview

Veilix gives you a different address for every site you sign up to, for example `x7k2m9pl4q@alias.veilix.fr`.
Emails sent to that alias are forwarded to your personal inbox, which is never shared with the site. If an alias starts receiving spam or leaks, you disable it: your personal email address stays untouched.

> Veilix is in **private beta**. It opens to everyone on **January 5, 2027** as a public beta with a 14-day trial, then launches officially on **February 1, 2027**. [Get notified when it opens](https://veilix.fr/beta).

## Features

| | |
|---|---|
| **Aliases on demand** | A random address per site, with a label and custom tags |
| **Email forwarding** | Attachments included, to one or several destination inboxes |
| **Reply from the alias** | Reply without revealing your personal address |
| **Enable and disable** | A disabled alias stops forwarding |
| **Inboxes** | Addresses confirmed once, default inbox, one-click alias creation |
| **Sender blocking** | By address or by whole domain, subdomains included, and in one click from every forwarded email |
| **Switch off from the email** | Every forwarded message carries a signed link to switch the alias off, with confirmation |
| **Per-alias statistics** | Forwarded and blocked messages |
| **Unusual sender** | After 7 days, a new sender on an alias is flagged in the subject line and in the dashboard |
| **PGP encryption** | Forwarded emails can be encrypted with your public key (PGP/MIME) |
| **API keys** | `vlx_…` tokens to create and manage aliases programmatically |
| **Weekly report** | Summary of your aliases' activity, can be turned off |
| **Data export** | GDPR export from the settings |
| **Custom domains** | Coming soon |

## Privacy and security

- **No password.** Your browser generates a key. To get it back on another device, you choose a **passkey** (WebAuthn, PRF extension), a **recovery file** or a **12-word phrase** ([bip39](https://github.com/bitcoinjs/bip39)), and you can combine them. For passkeys and files, the server only keeps a blob encrypted on your device, which it cannot open and which you can revoke. There is no email-based recovery: if you lose all your methods, access cannot be restored. During the beta, a contact email, stored encrypted, is used only to communicate with you during the test; it is never used to log in.
- **One encryption key per account.** Destination addresses, contact address, blocked senders and correspondents are encrypted with AES-256-GCM under a key unique to each account, itself encrypted by a master key kept outside the database (environment variable, or a key management service: OpenBao/Vault Transit or Scaleway Key Manager via `KEK_PROVIDER`).
- **Encrypted at rest, not zero-knowledge.** To forward your emails while you are offline, the server must be able to read your destination address. A stolen copy of the database is not enough to read addresses, but a compromised running server could.
- **Content not stored.** Emails are forwarded, not stored. No activity logs.
- **No tracking cookies.** Audience measurement (Vercel Analytics, cookieless) only covers public pages; the dashboard, settings and signup are excluded.
- **Servers in Europe, partial sovereignty**: API and database on Railway (Amsterdam), website on Vercel (served from Paris), email through Mailgun (EU region). These three providers are US companies subject to the CLOUD Act: server location alone does not guarantee European sovereignty. Moving to European providers is on the [roadmap](https://veilix.fr/feuille-de-route), and you can self-host Veilix.
- **Public code**: everything running in production lives in this repository.

Every piece of stored data, its protection and its retention is listed on the [Transparency page](https://veilix.fr/transparence).

### Reporting a vulnerability

Email **security@veilix.fr** with a description and steps to reproduce, and do not disclose it publicly before it is fixed. Every confirmed vulnerability is fixed within one week. Details at [veilix.fr/securite](https://veilix.fr/securite) and in [`security.txt`](veilix-frontend/public/.well-known/security.txt).

## Architecture

### How an email travels

<img src=".github/architecture/parcours-email-sombre.png" alt="Email flow: sender, Mailgun inbound, Veilix API, Mailgun outbound, your personal inbox" width="100%">

1. An email reaches `…@alias.veilix.fr`. Mailgun forwards it to the API (`POST /email/inbound`) with a verified signature.
2. The API finds the alias, applies blocks, quotas and leak detection, encrypts with PGP if enabled, then sends the email on to your inbox.
3. When you reply, the message goes back through the same path and the sender only sees the alias.
4. Failures and complaints come back through `POST /email/events`.

### Website and account

<img src=".github/architecture/site-et-compte-sombre.png" alt="Your browser loads pages from veilix.fr and calls api.veilix.fr directly" width="70%">

The website only renders the interface: your browser talks to the API directly, using the key it generated.

## Tech stack

| Part | Technologies |
|---|---|
| Website | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| API | Python 3.12, FastAPI, SQLAlchemy 2, Alembic |
| Database | PostgreSQL |
| Email | Mailgun (inbound routes, sending, webhooks) |
| Encryption | `cryptography` (AES-256-GCM), Sequoia PGP (`pysequoia`) |

## Running Veilix locally

### With Docker (easiest)

Requirements: [Docker](https://docs.docker.com/get-docker/) with Docker Compose.

```bash
git clone https://github.com/VeilixHQ/Veilix.git && cd Veilix
```

```bash
cp .env.example .env
```

Generate the two secrets and paste them into `.env` (`ENCRYPTION_KEY`, then `HMAC_SECRET`):

```bash
python3 -c "import base64, secrets; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())"
```

```bash
python3 -c "import secrets; print(secrets.token_hex(32))"
```

```bash
docker compose up -d --build
```

The website runs on `http://localhost:3000` and the API on `http://localhost:8000`. PostgreSQL and migrations are handled automatically.

To receive and forward real emails, also fill in the Mailgun variables and your domain in `.env`. Without them, the interface and alias creation work, but no email is forwarded.

### Without Docker

#### Requirements

- Python 3.12
- Node.js 22
- PostgreSQL 16 or later

#### API

```bash
cd Backend
```

```bash
python3.12 -m venv .venv && source .venv/bin/activate
```

```bash
pip install -r requirements-dev.txt
```

```bash
cp .env.example .env
```

Fill in `.env` (see [`Backend/.env.example`](Backend/.env.example)), then:

```bash
alembic upgrade head
```

```bash
uvicorn app.main:app --reload
```

The API listens on `http://127.0.0.1:8000`.

#### Website

```bash
cd veilix-frontend
```

```bash
npm ci
```

```bash
cp .env.example .env.local
```

```bash
npm run dev
```

The website is available at `http://localhost:3000`.

## Tests

API tests use a dedicated PostgreSQL database whose name must contain `test`:

```bash
cd Backend && TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/veilix_test python -m pytest -q
```

Website checks:

```bash
cd veilix-frontend && npx tsc --noEmit && npm run lint && npm run build
```

API tests run automatically on GitHub Actions on every push to `main` and every pull request.

## Contributing

If you like the project, the easiest way to support it is to [give it a star](https://github.com/VeilixHQ/Veilix) and tell others about it.

Bug reports and suggestions are welcome in the [issues](https://github.com/VeilixHQ/Veilix/issues). For a pull request:

1. API tests and the website build must pass.
2. User-facing text is written in French and English.
3. For a security issue, email security@veilix.fr instead of opening a public issue.

## Contact

| Topic | Address |
|---|---|
| General questions | contact@veilix.fr |
| Support | support@veilix.fr |
| Security | security@veilix.fr |
| Legal, GDPR | legal@veilix.fr |
| Partnerships | partnership@veilix.fr |

## License

Veilix is released under the **GNU Affero General Public License v3.0** ([full text](LICENSE)).

You may use, study, modify and redistribute this code. If you run a modified version of Veilix as a network service, you must publish its source code under the same license. The "Veilix" name and logo are not covered by this license.
