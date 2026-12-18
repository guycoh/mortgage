# תמהיל אופטימלי on /aa111test

Local evaluation on 18 December 2026 against `da3ee26`. This change is confined to the aa111 engine. Existing loan balances, whole-debt decisions, bank selection, product menus, reset periods, appraisal costs, eligibility protections, and advisor bounds remain in force.

## What changed

The original search alternated between changing debts at fixed terms and changing terms at fixed debts. Its node limit, one-year increments and per-tranche rounding reserve can leave feasible points unexplored. A second pass now solves debts and terms together, then checks fixed-debt and fixed-term alternatives. It caps the worst scenario inside the optimization, even for objectives with zero weight on stress cost. It prices the final shekel amounts through the same proposal code as the original answer.

For an existing offer, a challenger must pass the goal's checks without increasing the starting payment, duration, board payments or cost, forecast payments, worst scenario total, or worst peak payment. The shorter-term goal compares months first. Payment relief takes account of the extra total cost of buying relief. Cost comparisons require more than ₪1 of risk-weighted improvement. Separate checks protect the five-year guard and stability goal. A savings refusal gets another attempt at the budget boundary. Only the rounding allowance in the solver changes. The payment on the board must still fit.

A bank can also compete on the mortgage and loans together if a separate consolidation is available only elsewhere. On combined lines the second-lien collateral check runs even without income.

For non-bank offers the initial full search still runs on up to four products per lien. A further bounded search tries eligible products on the winning lien, including those outside the shortlist. It rebuilds the pricing, loan size, term, age, collateral, income and file fee constraints for each product. An advisor's fixed selection stays fixed. A displaced lender remains available when building combined offers. This pass applies to ordinary offers with new amortizing tranches. It skips debt due now, balloons, special relaxations of the cheap-debt rule and offers carried forward from a lower budget. The original search still evaluates these cases. The bank search retains the existing policy of staying with the customer's bank unless the advisor selects another.

The form supplies net income before deducting the loans on the board. For bank affordability, retained consumer loans with over 18 months left reduce disposable income. Paying one off removes its deduction. New home-secured debt counts in the numerator, including an all-purpose tranche displayed in the loans section. The bank test uses the post-grace payment and includes monthly interest on fully deferred balloons. The tighter condition is applied when needed so a redundant constraint does not change solver branching. The final rows are checked again. See [Bank of Israel Directive 329, Appendix A](https://www.boi.org.il/media/ptciib1v/h2840.pdf#page=10).

The engine retains its conservative practice of counting all remaining mortgage payments. Income, other fixed expenses outside the board, property value and repayment sources for balloons still need verification. Unknown income cannot establish affordability. Non-bank products retain their own underwriting rules. Where the board supplies a newer prime rate, pricing, rate checks and explanatory text now use that observation together.

## Matched comparison

47 parsed bank letters and eight report cases (seven reports and a merged household), each with default inputs and a modelled profile. The latter uses age 42, net income approximating a 30% starting debt service ratio and property value approximating 50% mortgage LTV. Those profile values are assumptions. Both engines used the same Bank of Israel market build (October 2026 bank observations, 4.75% prime), fee table effective 14 December 2026, and 15 December 2026 forecast. The board assumed 2% inflation and a 4.5% discount rate. [BoI comparison data](https://boi.org.il/information/bank-paymnts/financial-education/campaigns/boi-equator/mortgage/) describes aggregate pricing. An individual quote may differ.

Each count represents one offered household × profile × goal, including goals that point to the same mix. A gain is a newly offered goal. Better requires at least one lower figure and none higher across starting payment, months, board total, forecast total, worst total and peak payment, at display precision. A mix of increases and decreases is flagged separately. Refused goals on both sides do not count.

| Goal | Better | Same | Gained | Mixed | Worse | Lost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Balanced | 2 | 64 | 0 | 0 | 0 | 0 |
| Payment | 8 | 70 | 0 | 0 | 0 | 0 |
| Savings | 8 | 56 | 2 | 0 | 0 | 0 |
| Stability | 4 | 72 | 0 | 0 | 0 | 0 |
| Shorter term | 8 | 66 | 0 | 0 | 0 | 0 |
| Consolidation | 1 | 12 | 0 | 0 | 0 | 0 |
| Non-bank consolidation | 0 | 11 | 1 | 0 | 0 | 0 |
| Consolidation payment | 0 | 13 | 0 | 0 | 0 | 0 |
| Consolidation savings | 0 | 7 | 0 | 0 | 0 | 0 |
| Combined balanced | 0 | 13 | 0 | 0 | 0 | 0 |
| Combined payment | 0 | 13 | 0 | 0 | 0 | 0 |
| Combined savings | 0 | 13 | 0 | 0 | 0 | 0 |
| **Total** | **31** | **410** | **3** | **0** | **0** | **0** |

- On r03 with income and value unspecified, consolidation went from ₪4,716 to ₪4,433 per month. The worst monthly payment fell from ₪4,962 to ₪4,549. Forecast payments fell by ₪14,154 versus the old offer. They still exceed keeping the original debts by ₪11,584. This is payment relief at a cost. The non-bank alternative remains available separately.
- On L33 both profiles gained a 19-year savings offer at ₪1,179 against a ₪1,180 budget. The forecast total fell from ₪279,696 on the original debt to ₪268,925. The old savings search stopped at a 20-year candidate below the materiality threshold. The recommendation changed from shortening to savings. The shorter-term alternative stayed available.
- The other improvements were modest. Some reduced stress exposure while the rounded forecast cost stayed unchanged. Savings across alternatives and repeated profiles must not be added together.
- Median computation time in the initial paired run rose from 2.34 to 2.44 seconds. After widening the product search, the 110 profiles returned the same counts and had a median of 3.11 seconds and a maximum of 88 seconds under concurrent load. These are workload observations with different processor contention. Node limits still apply. This sample cannot establish global optimality or guarantee lender approval.

## Separate archive and synthetic checks

The local report-drops archive contained 43 unique PDFs, with no byte-identical files in the first set. One was an image with no text layer. The 37 readable credit reports and five bank letters were imported individually through the board parsers. File uniqueness does not establish that every borrower is different. No borrower identifiers or PDFs are included here.

In the initial holdout run, 84 profiles had 489 existing offers. Across the six measures above, 25 improved and 464 were unchanged. None were lost, gained, mixed or worse. These improvements covered nine files. After widening the lender comparison, a repeat on D12, D14, D17, D19, D31 and D33 produced the same changes. The remaining archive files were tested before that last extension.

| Goal | Better | Same |
| --- | ---: | ---: |
| Balanced | 2 | 49 |
| Payment | 2 | 51 |
| Savings | 5 | 40 |
| Stability | 0 | 47 |
| Shorter term | 8 | 46 |
| Non-bank refinance fallback | 0 | 5 |
| Consolidation | 0 | 43 |
| Non-bank consolidation | 2 | 27 |
| Consolidation payment | 0 | 43 |
| Consolidation savings | 0 | 20 |
| Combined balanced | 3 | 25 |
| Combined payment | 1 | 37 |
| Combined savings | 2 | 31 |

On D12 the non-bank consolidation reduced the monthly payment by ₪30 and the forecast total by ₪1,489 versus the previous proposal. On D17 the default combined savings proposal reduced peak payment by ₪173 and forecast payments by ₪1,171.

A separate randomized run covered 100 synthetic households (seed 20261218, 31,163 checks). The lender flow checks included a further 45 random households (seed 2026) with the wider product search. The offline checks cover a nine-product second-lien pool, income and grace-period boundaries, locked lender selection and prime changes. No file identifiers or fixture-specific rates enter the search.

The shared verifier now compares cash-out costs against a reference that funds the same cash, tests the exact funded stress reference even if refinancing lowers the total, and treats a separately labelled non-bank backup as a different lender category from the bank payment goal. The earlier checks flagged these cases on the baseline engine too. The fee and payback thresholds are unchanged.

## Repeating the checks

From this worktree with dependencies available, run the offline checks and compare with an unmodified copy of the baseline engine. The baseline directory needs its sibling `../nonbank.ts`. The comparison reads the local report fixtures and bank templates, and by default fetches public market data once for both engines. To reuse specific observations supply `--market path.json --forecast path.json`. Use `--only L33,r03` for a short comparison.

```powershell
npx tsx --tsconfig tsconfig.json scripts/aa111-optimizer-check.mts
npx tsx --tsconfig tsconfig.json scripts/aa111-compare.mts ../mortgage-aa111-lenders/app/aa111test/lib/automix
npx tsx --tsconfig tsconfig.json scripts/aa111-compare.mts ../mortgage-aa111-lenders/app/aa111test/lib/automix --drops ../report-drops
npx tsx --tsconfig tsconfig.json scripts/aa111-lender-flow-check.mts --quick --seed 111 --fuzz 12
```
