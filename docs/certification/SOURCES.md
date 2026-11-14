# Sources of the LEED v5 BD+C New Construction catalog

Retrieved and verified on 2026-11-14. The verified data is `leed-v5-bdc-nc.source.json`; the app module is generated from it by `scripts/gen-leed-catalog.ts`.

| Source | Used for |
|---|---|
| [LEED v5 BD+C Rating System, July 2026 edition (PDF)](https://www.usgbc.org/sites/default/files/2026-07/LEED%20v5%20BD%2BC%20Rating%20System_July%202026.pdf), reflects the addenda released 2026-07-31 | Categories, criterion codes and names, prerequisite/credit type, option point maxima, MRp2/MRc2 requirements and pathway bands, Platinum requirements (Appendix I) |
| [LEED v5 BD+C New Construction scorecard (XLSX)](https://build.usgbc.org/leed-v5-scorecard-bdc-nc) | Cross-check of every point value (identical to the rating system) |
| [LEED v5 rating system resource page](https://www.usgbc.org/resources/leed-v5-rating-system-building-design-and-construction) | Edition |
| [LEED overview (USGBC)](https://www.usgbc.org/leed) | Certification levels 40/50/60/80 (not stated in the v5 rating-system text) |
| [Minimum Program Requirements](https://www.usgbc.org/leed-tools/minimum-program-requirements) | The three MPRs |

Not used for criteria or points: the [interactive scorecard](https://www.usgbc.org/leed-tools/scorecard), which is LEED v4.1.

## Checks

- Sum of NC credit maxima = 110 = published total; every category maximum matches (IP 1, LT 15, SS 11, WE 9, EA 33, MR 18, EQ 13, PR 10). Enforced by `tests/certification.test.ts`.
- 16 prerequisites, 33 credits; Core-and-Shell-only items excluded.

## Known gaps

- Per-threshold point tables of MRc3, MRc4, MRc5 and several LT/SS/WE credits are not catalogued (option maxima only).
- LTc2 Option 3 combinability, and OR vs AND/OR in WEc2/EAc3, are approximated (credit maximum always enforced).
- MRp2 acceptable data sources beyond "GWP per unit × quantity or LCA software A1–A3" were not taken from the reference guide body.
- No independent secondary cross-check was possible (CaGBC fact sheet returned 403).
