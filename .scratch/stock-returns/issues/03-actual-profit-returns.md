# 03: Net returns into actual profit

**What to build:** Actual profit counts units sold, not units ordered, and keeps
the courier bill and damaged cost that a return leaves behind.

**Blocked by:** 02

**Status:** done

- [x] `calculateOrderActualProfit` takes returned and restocked quantities.
- [x] Product sales and discount use sold units; product cost keeps damaged
      units and gives restocked units back.
- [x] Courier cost stays with the order; overhead is spread over sold units.
- [x] Fully returned orders appear as a "Returns & write-offs" row.
- [x] The report includes delivered and returned orders and still reconciles.
- [x] The order detail page shows net units, returns and the honest profit.
- [x] Tests cover partial and full returns in the report.
