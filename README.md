# LKNZMZD SHIFTGUARD

Employee-first shift and gross pay reconciliation. **v0.1.0 — local-first development prototype.**

## Run
Requires Python 3 for the static development server (no Python packages).
```sh
python -m http.server 8080 --bind 127.0.0.1
```
Open http://127.0.0.1:8080. Keep the same origin to retain local records.

Run core checks using Node.js:
```sh
node tests/core.test.mjs
```

## Scope
- Manual shift start/end, unpaid breaks, hourly gross rates and per-shift manual gross premiums.
- Overlap rejection, overnight duration, month totals, comparable gross payslip difference.
- Browser-local shift records and JSON export; no accounts or server storage.
- EUR only. Gross estimates, not payroll or legal advice. Date/time arithmetic uses wall-clock minutes, not elapsed time over daylight-saving changes. Shifts are assigned to their starting month. Pay rounds to cents per shift. The payslip amount is temporary and not saved.
- Export is not yet a restorable backup; imports, edit history and cross-device access are planned. Browser storage can be deleted or read by anyone with access to that browser profile.

## Roadmap
v0.2: edit/corrections, import validation, backup restoration, CSV export and audit trail.
v0.3: timezone-aware shift splitting, explicit contractual overtime and premium rules, reproducible calculation breakdown.
v0.4: manual payslip line-item reconciliation, discrepancy evidence report.
v0.5: secure opt-in sync, authentication and data export/deletion.
v1.0: validated worker pilot and independent jurisdiction-specific review before legal or payroll claims.

No employer-specific or personal records belong in this public repository.
