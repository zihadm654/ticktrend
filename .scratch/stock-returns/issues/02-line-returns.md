# 02: Record returns by line

**What to build:** A return is a dated event with one row per line, carrying the
returned quantity and how many units go back on the shelf.

**Blocked by:** None

**Status:** ready

- [ ] `order_returns` and `order_return_items` exist, with quantity checks.
- [ ] `recordOrderReturn` validates remaining quantity, inserts the event,
      restocks only the restocked units, posts `sale_return`/`cogs_return` when
      accounting is on, and writes a timeline event.
- [ ] A full return reverses the whole order total and cost and moves the order
      to `returned` once.
- [ ] A partial return leaves the order delivered and can be repeated until the
      units run out.
- [ ] The order detail page has a return form with per-line quantity and
      restock controls, and shows returned units.
- [ ] Tests cover partial, repeated and full returns, damaged units and stock.
