# LKNZMZD SHIFTGUARD

Employee-first shift and gross pay reconciliation. **v0.2.0 — Data Management & Reliability.**

## Run

No runtime dependencies, accounts, API keys, or server-side storage. Serve the repository over HTTP(S) rather than opening the HTML directly:

```sh
python -m http.server 8080 --bind 127.0.0.1
```

Open http://127.0.0.1:8080. Keep the same origin to retain local records.

## v0.2 features

- Record overnight shifts, unpaid breaks, hourly gross rates and manually entered premiums.
- Edit or delete shifts, with mandatory correction reasons and retained before/after values.
- Reject invalid shifts, overlapping time ranges and duplicate IDs.
- Compare monthly gross estimates to a comparable payslip amount.
- Export a selected month's shift-level CSV (rates, paid minutes, base gross, premium and estimated gross).
- Download a JSON backup containing all shifts and correction history. Restore a validated JSON backup after explicit acknowledgement and confirmation.
- Read v0.1 browser records and old v1 JSON exports. The first successful write upgrades the stored format; earlier change history cannot be reconstructed.
- Lock an unreadable ledger against ordinary writes, offer a raw-data download, and allow explicit recovery from a valid backup.
- Detect stale tabs, check the last-read storage value before saving, and serialize cooperative writes with Web Locks when available. Without Web Locks, use a single editing tab (compare-and-write is not atomic).

## Data and backups

JSON is the restore format. CSV is a review/reporting format, not a backup. Restoring replaces **all current shifts and correction history**, even when a different month is selected. Export current data and verify the downloaded file before replacing. The app does not download records automatically or verify that the browser saved a requested download.

The ledger uses a versioned baseline plus an ordered change history. Imports are fully replayed to validate shift entries, prior values, record IDs, timestamps, and overlaps. Current totals are recalculated from replayed data, not trusted from a JSON file. For resource protection the current release limits JSON to 2,000,000 UTF-8 bytes and 5,000 baseline entries or changes each (up to 5,000 current shifts). If capacity is reached, export and retain the current ledger before starting a separate archive. The app does not yet support automatic archive rotation. Invalid or oversized imports never replace current records.

All data stays in browser localStorage under the existing key `shiftguard.v1`. The app requests no backend. Records and downloaded backups are not encrypted; anyone with access to the browser profile/files may read them. Deleting a shift removes it from totals, but its values remain in the correction history, so it is **not** a privacy erasure. Restoring replaces the current local history; the history is neither tamper-proof nor externally timestamped. No employer-specific or personal records belong in this public repository.

## Calculation limitations

EUR only. Gross estimates, not payroll or legal advice. Date/time arithmetic uses wall-clock minutes, not elapsed time over daylight-saving changes. Shifts are assigned to their starting month. Pay rounds to cents per shift. The comparable payslip amount is temporary and not saved. Overtime, rest-period laws, holiday/night rules, taxes, and monthly salary contracts are not automated.

## Testing

No dependency install is needed for the calculation, ledger and DOM-event integration checks (the latter exercises application handlers in a lightweight harness, not a browser):

```sh
node --test tests/*.test.mjs
```

Browser smoke tests require Playwright and a Chromium runtime (development only):

```sh
npm install --no-save playwright
npx playwright install chromium
node tests/browser.smoke.cjs
```

Optionally set `CHROMIUM_PATH` to an installed Chromium binary and `SCREENSHOT_PATH` to a local screenshot output path. The smoke suite starts an isolated temporary HTTP server and checks migrations, corrections, reload persistence, downloads, restore validation, storage failure, stale tabs and a 390px mobile viewport with synthetic data.

## Roadmap

- v0.3: timezone-aware shift splitting, explicit contractual overtime and premium rules, reproducible calculation breakdown.
- v0.4: manual payslip line-item reconciliation, discrepancy evidence report.
- v0.5: secure opt-in sync, authentication and data export/deletion.
- v1.0: validated worker pilot and independent jurisdiction-specific review before legal or payroll claims.
