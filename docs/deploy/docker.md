# Self-host with Docker

Run TickTrendFit on any machine with Docker: a VPS, a home server, or a free cloud
VM (Oracle Cloud's Always Free tier, for example). This is the free path
that's also fine for a real business, because you're not bound by a hosting
plan's non-commercial terms.

The repo ships with:

- `Dockerfile`: a small production image (Next.js standalone output, runs as a
  non-root user). A second target, `tools`, runs migrations and the seed.
- `compose.yaml`: Postgres, a one-off `setup` service (migrate, then seed),
  and the web app. Images you upload are kept in a volume.

## Quick start

On the server, with Docker and Docker Compose installed:

```bash
git clone https://github.com/<you>/<your-fork>.git ticktrendfit && cd ticktrendfit
cp .env.example .env
```

Edit `.env` and set at least:

```bash
POSTGRES_PASSWORD=<a long random password>
BETTER_AUTH_SECRET=<output of: openssl rand -hex 32>
NEXT_PUBLIC_APP_URL=https://shop.example.com   # your domain, or http://localhost:3000 to try it
ADMIN_EMAIL=you@example.com
ADMIN_PASSWORD=<a strong password>
# SEED_DEMO_DATA=false   # uncomment for a real store with an empty catalog
```

Leave `DATABASE_URL` unset: `compose.yaml` points the app at its own Postgres.
Then:

```bash
docker compose up -d --build
```

The first build takes a few minutes. `setup` waits for Postgres, applies
migrations, runs the seed, and exits. After that the app starts on port 3000.
Open `http://<server>:3000`, place a test order, and sign in at `/admin`.

## HTTPS and client addresses

Put a reverse proxy in front for HTTPS. The admin requires
`NEXT_PUBLIC_APP_URL` to be `https://` unless it's `localhost`. Caddy gets and
renews certificates automatically. A complete `Caddyfile`:

```
shop.example.com {
    reverse_proxy localhost:3000
}
```

Rate limits (checkout, order tracking, reviews, admin sign-in) key on the
client address. TickTrendFit takes it from the last hop in `X-Forwarded-For`, which
Caddy and nginx append for you. **Don't expose port 3000 directly to the
internet**, or clients can pick their own address. Per-phone limits still
apply either way. With Caddy on the same machine, bind the app to localhost
by changing the port mapping in `compose.yaml` to `"127.0.0.1:3000:3000"`.

## Updating

```bash
git pull
docker compose up -d --build
```

`setup` runs again and applies any new migrations. The seed is idempotent:
it never resets your admin account or catalog edits.

The release that makes product costs required needs one preparatory deploy:
upgrade to the version with **Admin → Books → Cost correction required**, set a
cost on every product option, and clear every delivered row in the correction
queue. The following migration refuses to run, naming `product_variants` or
`order_items`, until it is. It fills returned lines from their option cost (a
return already nets to zero) and unsold lines from their option cost; delivered
history is never rewritten silently. Stop the old app before running the new
`tools` image so the brief migration window cannot receive a checkout from the
old code.

The release that adds stock value and line returns has two additive migrations:
`0007` adds the non-cash `opening_stock` kind, and `0008` adds the return header
and line tables. `setup` applies both. A new store enters **Opening stock** in the
books setup prompt; a store already running the books records later supplier
payments from the **Stock at cost** panel. Returns are recorded line by line on a
delivered or shipped order, with a restocked quantity for the units fit for the
shelf.

## Backups

Everything that matters is in two volumes:

| Volume | Contents | Back up with |
|---|---|---|
| `db` | Postgres data | `docker compose exec db pg_dump -U ttf ttf > ttf-$(date +%F).sql` |
| `uploads` | admin-uploaded images (`STORAGE_ADAPTER=local`) | `docker run --rm -v ttf_uploads:/data -v "$PWD":/backup alpine tar czf /backup/uploads.tgz -C /data .` |

The volume name is prefixed with the project directory name (`ticktrendfit_` if you
cloned into `ticktrendfit/`). Check it with `docker volume ls`. To keep images in
object storage instead, see [storage.md](storage.md).

## Using an external database

To use Neon or another managed Postgres instead of the bundled one, set
`DATABASE_URL` in `.env`, remove the `db` service, and remove the
`DATABASE_URL` overrides under `setup` and `app` in `compose.yaml`.

## Building the image on its own

```bash
docker build -t ticktrendfit .                          # web server
docker build -t ticktrendfit-tools --target tools .     # migrate + seed runner
docker run --rm --env-file .env ticktrendfit-tools      # needs DATABASE_URL in .env
docker run -d -p 3000:3000 --env-file .env -v ticktrendfit-data:/app/.data ticktrendfit
```

No database is needed at build time.

## What was verified

Before release, this setup was run from a clean copy of the repo with Podman
and `podman-compose`: the image built, `setup` migrated and seeded, a
checkout completed, an admin image upload was served, and the order and the
image both survived `compose down` / `up`. Docker Engine and Docker Compose
v2 read the same files.
