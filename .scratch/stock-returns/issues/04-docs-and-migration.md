# 04: Document and migrate the new model

**What to build:** The ADR, glossary and spec describe stock as an asset and
returns as line events, and the migration upgrades an existing store safely.

**Blocked by:** 01, 02, 03

**Status:** done

- [x] ADR-0002 describes the implemented stock balance, not a future one.
- [x] GLOSSARY defines stock value, opening stock and return quantity.
- [x] `docs/SPEC.md` records the return and stock behaviour.
- [x] The migration adds the new enum value, return tables and checks without
      needing data the admin cannot supply.
- [x] Deploy docs mention the new migration and the stock setup step.
