# TickTrendFit

**An open-source watch shop you can run for ৳0.** A deal-driven storefront
modelled on Jomashop, plus a full admin panel, built for shops that confirm
orders by phone and take Cash on Delivery, bKash or Nagad instead of card
payments.

Built for Bangladesh first, configurable for any market: currency, delivery
zones and payment methods all live in one config file.

[![CI](https://github.com/zihadm654/ticktrend/actions/workflows/ci.yml/badge.svg)](https://github.com/your-org/ticktrendfit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

Deploy your own copy to get a public demo: set `DEMO_MODE` and every visitor gets a
private copy of the store for 2 hours. Edit products, confirm and ship orders, rearrange the
homepage and place orders; nobody else sees your changes.

> **Paused demo?** When a deployment sets `DEMO_PAUSED=true`, "Try the admin" is
> paused while the storefront stays live to browse. To try the admin, run the
> whole store on your machine with no accounts or configuration: see
> [Try it locally](#try-it-locally-no-accounts-needed).

![Storefront home page](docs/screenshots/storefront/home.webp)

> [!NOTE]
> The screenshots in this README and in `docs/SCREENSHOTS.md` were captured from
> the template's earlier demo catalog. The layout is current; the merchandise is
> not. Run `pnpm dev` after seeding to see the watch catalog.

## What you get

**Storefront** (no customer accounts; customers are identified by phone number)
- Brand-first navigation, strikethrough prices and deal badges, and filters
  built for watches: movement, case size, brand type, condition, case
  material, strap, water resistance and grouped features
- Product pages with grouped feature chips, dial/strap options, a spec table,
  gallery, related watches, and (optional) verified-purchase reviews
- A checkout that asks only for name, phone and address, with COD or manual
  bKash/Nagad (the customer enters the TrxID)
- Order tracking by order number + phone, wishlist, recently viewed,
  coupons, search suggestions
- Mobile-first from 360 px, and fast: Lighthouse mobile 95 on home, listing
  and product pages

**Admin** (`/admin`)
- An order queue built around the confirmation call: status timeline, call
  log, notes, payment verification, courier and tracking details
- Products with dial/strap options and stock, brands, feature taxonomy,
  collections, homepage sections, banners, static pages, customers (with a
  block switch for fake orders), coupons, review moderation
- New-order alerts on Telegram or email

## Screenshots

<table>
<tr>
<td width="50%"><img src="docs/screenshots/storefront/listing.webp" alt="Product listing with filters"><br><sub>Listing with watch filters and live counts</sub></td>
<td width="50%"><img src="docs/screenshots/storefront/product.webp" alt="Product page"><br><sub>Product page</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/storefront/checkout.webp" alt="Checkout"><br><sub>Checkout: name, phone and address only</sub></td>
<td><img src="docs/screenshots/storefront/search-suggest.webp" alt="Search suggestions"><br><sub>Search suggestions</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/admin/overview.webp" alt="Admin overview"><br><sub>Admin overview: the call queue comes first</sub></td>
<td><img src="docs/screenshots/admin/order-detail.webp" alt="Admin order detail"><br><sub>Order detail: status, call log, payment</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/admin/product-editor.webp" alt="Product editor"><br><sub>Product editor</sub></td>
<td><img src="docs/screenshots/admin/homepage.webp" alt="Homepage manager"><br><sub>Homepage sections, drag to reorder</sub></td>
</tr>
</table>

<table><tr>
<td><img src="docs/screenshots/storefront/mobile-home.webp" alt="Home on a phone" width="200"></td>
<td><img src="docs/screenshots/storefront/mobile-filters.webp" alt="Filters on a phone" width="200"></td>
<td><img src="docs/screenshots/storefront/mobile-product.webp" alt="Product on a phone" width="200"></td>
<td><img src="docs/screenshots/admin/mobile-order-detail.webp" alt="Admin order on a phone" width="200"></td>
</tr></table>

**[See all 38 screenshots →](docs/SCREENSHOTS.md)**

## Try it locally (no accounts needed)

You need [Node.js](https://nodejs.org) 22 or newer and pnpm (`corepack enable`
installs it).

```bash
git clone https://github.com/zihadm654/ticktrend.git my-store && cd my-store
pnpm install
pnpm db:migrate   # creates the built-in local database in .data/
pnpm db:seed      # demo catalog, orders and an admin account
pnpm dev
```

- Storefront: http://localhost:3000
- Admin: http://localhost:3000/admin with `admin@example.com` / `admin1234`

No `.env` file is needed. Locally, TickTrendFit uses an embedded Postgres (PGlite),
prints order alerts to the terminal, and saves uploaded images to disk.

## Make it yours

Everything store-specific lives in **[`store.config.ts`](store.config.ts)**:
name, phone and WhatsApp, currency, delivery zones and fees, the
free-delivery threshold, payment methods with your bKash/Nagad numbers,
theme colours and corner style, feature flags (wishlist, reviews, coupons,
recently viewed), and SEO defaults. The file documents every field, and an
invalid value stops `pnpm dev` and `pnpm build` with the exact field and
reason.

Your catalog, homepage, banners and pages are managed in the admin panel.

## Deploy

| Option | Cost | Good for | Guide |
|---|---|---|---|
| **Vercel + Neon** | ৳0 | trying it, demos, a store you're setting up | [docs/deploy/vercel-neon.md](docs/deploy/vercel-neon.md) |
| **Docker** on your own server or a free VM | ৳0 on a free VM | a live business | [docs/deploy/docker.md](docs/deploy/docker.md) |

Running your own showcase? [docs/deploy/public-demo.md](docs/deploy/public-demo.md)
turns a deployment into a public demo where every visitor gets a private,
expiring admin sandbox (`DEMO_MODE`; never on a real store).

> [!WARNING]
> Vercel's free Hobby plan is licensed for **non-commercial use only**. Use it
> to try TickTrendFit. For a store taking real orders, upgrade to Vercel Pro or
> self-host with Docker.

Run your own copy: fork this repository, then use the deploy guides below.

Optional services, all with free tiers:

| Service | What it's for | Guide |
|---|---|---|
| Telegram bot or Resend | new-order alerts for your team | [docs/deploy/notifications.md](docs/deploy/notifications.md) |
| Cloudflare R2 (or any S3-compatible bucket) | product image uploads on Vercel | [docs/deploy/storage.md](docs/deploy/storage.md) |

Every environment variable is documented in [`.env.example`](.env.example).

## FAQ

**Do I need a payment gateway?**
No. Customers choose Cash on Delivery, or send money by bKash/Nagad and enter
the transaction ID. Your team verifies it during the confirmation call and
marks it in the admin.

**Do customers need an account?**
No. They check out with name, phone and address, and track orders with the
order number and phone. Only your team signs in, at `/admin`.

**How do I get rid of the demo data?**
For a real store, start from an empty database and seed only your admin
account: `SEED_DEMO_DATA=false pnpm db:seed` (or `pnpm db:seed --admin-only`).
The deploy guides show where to set it. Demo brands, products and photos are
fictional.

**Can I sell outside Bangladesh?**
Currency, delivery zones, payment labels and all text are configurable. Phone
number validation is Bangladesh-specific today (`src/lib/phone.ts`), so other
markets need a small change there.

**I forgot the admin password.**
The seed never changes an existing account. Set a new `ADMIN_EMAIL` and
`ADMIN_PASSWORD`, then run `pnpm db:seed --admin-only` (on Vercel, update the
variables and redeploy). That creates a second admin account you can sign in
with.

**How are customers protected from spam and abuse?**
Checkout, order tracking, reviews and admin sign-in are rate limited. Blocked
customers can't check out. Prices and stock are re-checked on the server for
every order. Uploads are type- and size-checked. In production, order details
stay out of server logs.

**How do I update to a newer version?**
Pull the changes. Vercel production deploys run new migrations automatically.
With Docker, run `docker compose up -d --build`. Locally, run
`pnpm db:migrate`.

**Can AI coding agents work on this?**
Yes, that's a design goal. [`AGENTS.md`](AGENTS.md) gives agents the
invariants, and [`CONTRIBUTING.md`](CONTRIBUTING.md) the map and recipes (add a
filter, a homepage section, a notification adapter, a feature flag).

## Tech

Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · shadcn/ui ·
Drizzle ORM · Postgres (PGlite locally) · Better Auth (admin only) · Zod

```bash
pnpm dev          # development server
pnpm build        # production build
pnpm lint         # ESLint
pnpm typecheck    # TypeScript
pnpm test         # unit and integration tests (run on an embedded database)
pnpm db:migrate   # apply migrations (local or DATABASE_URL)
pnpm db:seed      # idempotent seed; --admin-only for a clean store
```

## Documentation

| Doc | What's inside |
|---|---|
| [docs/SCREENSHOTS.md](docs/SCREENSHOTS.md) | Every storefront and admin screen, desktop and phone |
| [docs/SPEC.md](docs/SPEC.md) | The full functional spec: data model and every feature with acceptance criteria |
| [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | Design tokens and UI rules for the storefront and admin |
| [AGENTS.md](AGENTS.md) | Invariants for contributors and AI agents; the repo map and recipes are in [CONTRIBUTING.md](CONTRIBUTING.md) |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to set up, test and send a pull request |

## License

[MIT](LICENSE): free for personal and commercial use.
