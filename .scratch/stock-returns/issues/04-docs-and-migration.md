# 04: Document and migrate the new model

**What to build:** The ADR, glossary and spec describe stock as an asset and
returns as line events, and the migration upgrades an existing store safely.

**Blocked by:** 01, 02, 03

**Status:** ready

- [ ] ADR-0002 describes the implemented stock balance, not a future one.
- [ ] GLOSSARY defines stock value, opening stock and return quantity.
- [ ] `docs/SPEC.md` records the return and stock behaviour.
- [ ] The migration adds the new enum value, return tables and checks without
      needing data the admin cannot supply.
- [ ] Deploy docs mention the new migration and the stock setup step.
