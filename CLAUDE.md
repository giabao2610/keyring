# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Keyring is a rent ledger for the owner of one small boarding house (dãy trọ), replacing a spreadsheet. Plain HTML/CSS/JS PWA: no build, no runtime dependencies, no backend. Sibling of Leanly (`giam-mo-bung`), Evenly (`chia-tien`) and Rently (`tien-tro`), sharing their palette and type. UI text, comments, test names, docs and commit messages are in Vietnamese.

## Commands

```bash
python3 -m http.server 8000                               # file:// won't work (ES modules)
npm test                                                  # node --test, Node ≥ 20.12
node --test --test-name-pattern="nợ mấy tháng" test/      # matching tests only
```

Everything except `app.js`, `ui.js` and `slip-image.js` is DOM-free and tested. Check UI changes in a browser at 375px and ≥ 1000px (the list becomes a full table at 62rem), light and dark, and at 320px with `html { font-size: 160% }` (no number may be cut off, nothing may scroll sideways). The service worker serves cached files first, so after an edit the first reload still shows old code.

## Modules

- `data.js`: data shape (documented at the top), `parseData()` as the single gate for stored data, backups and imports, migrations, backup reminder.
- `ledger.js`: all billing rules, tenants moving out and in. `slip.js`: slip content, used by the sheet, the image and the text copy. `format.js`: money, month and number parsing.
- `sheet.js` maps spreadsheet rows to data and back; `mergeTable()` adds or replaces one month of an existing ledger (adding a month before existing ones leaves their amounts unchanged), `mismatches()` lists the rooms where the sheet disagrees with the previous month. The owner's real sheets are irregular (unnamed or misnamed new-water column, “trống” typed into a reading cell, readings blanked to hide a negative total, no price columns so prices are guessed from the totals); each case has a test with invented numbers. `xlsx.js` is a minimal .xlsx reader/writer (cached formula values only).
- `google.js`: one-way copy of the ledger to the owner's Google Sheet. `SCRIPT` is the Apps Script the owner pastes into the sheet and deploys as a web app; the app POSTs changed months to it. `test/google-gia.js` is a fake sheet that runs the real `SCRIPT`.
- `vietqr.js` builds the EMVCo/NAPAS string, `qr.js` encodes it (byte mode, level M, versions 1–13).
- `app.js`: state, rendering, events. `ui.js`: `el()`, toast, `ask()`, sheets, file sharing.

## Docs and releases

- `docs/huong-dan.md` is the owner's guide (non-technical reader), `docs/van-hanh.md` is for whoever runs the app (releasing, rolling back, setting up the owner's device, troubleshooting), `docs/ky-thuat.md` is for developers (structure, data, decisions). The README only introduces the app and links to them. They quote button labels, messages and limits from the app: when one changes, update the docs in the same commit.
- GitHub Pages serves the root of `main` at https://giabao2610.github.io/keyring/, so **pushing to `main` releases to the owner's device**. Run the tests first, and keep unfinished work on another branch.
- Raising `DATA_VERSION` can't be rolled back once released: older code refuses newer data.

## Rules that are easy to break

- **Carried values are derived, not stored.** Old readings and old debt come from the previous month through `history()` in `ledger.js`. `eOld`, `wOld`, `debt` exist on a bill only as manual overrides; deleting the key returns to the carried value. Don't write them when opening a month. `mergeTable()` pins them per room, at the next month that room appears in (it may skip months), then unpins the ones that equal the carried value.
- **`billOf().left` is what can still be collected in that month now.** Payments made in later months (`later`, `laterIn`), or a debt typed by hand there (`moved`), are taken off, so an old month never asks for the same debt twice. What a month carries over is `total - paid`; that is the “Còn thiếu” column in Excel and on Google.
- Prices live on the month and rent on the bill, so past months never change when prices do. Changing a price in a month that already has usage would change bills that are already paid, so `changePrice()` asks; “from next month” is stored in the month's `next` and used by `openNextMonth()`.
- `vacant` removes that month's charges. A tenant who leaves during a month gets `leaving: true` instead, and `openNextMonth()` turns it into a vacant room. The way back is `moveIn()` for a new tenant, who must not inherit the previous one's debt or credit (`newTenant` on the bill stops the carry; don't use `debt: 0`, clearing the field would bring the old debt back), or `stay()` when the old tenant never left. In a month that isn't the latest, a room can only be marked vacant for that month.
- An unread or backwards reading contributes 0đ and marks the bill not ready (`isReady`): no slip can be sent. Unread usage rolls into the next reading.
- `parseMoney` reads any number under 10,000 as thousands, separator or not (`1.300` is 1,300,000đ); smaller amounts need a unit (`5.000đ`, `5k`), which `moneyInput` adds. `parseMoney(moneyInput(n))` must equal `n`. In a spreadsheet cell a separated number is exact (`sheet.js`). Use `parseCount` for meter readings and `parsePrice` for unit prices (`3,5` is 3,500đ).
- Destructive or money-changing actions go through `act(msg, change)`, which snapshots data and offers "Hoàn tác". Undo restores the whole ledger, so every `save()` drops a pending undo button (`dropUndo()`); keep `undo: true` on it. When the owner has to choose or could lose months, call `ask(title, notes, choices)` first. `#ask` must stay the last dialog in `index.html`: it opens on top of others, and `notify()` uses the last open one.
- The app may be open in two windows sharing one ledger. All writes go through `save()`: if another window has written since (`seen`), it reloads and refuses, otherwise a stale copy would overwrite newer data here and on Google. It also refuses anything `parseData()` would reject on the next start.
- In the room sheet, leaving a field re-renders while the finger is already on the next one. Keep existing inputs (`renderExtras()` reuses them) and wrap renders that add or remove lines in `steady()`. Don't use `steady()` for payments: it scrolls the next-room button out of view on short screens.
- Excel users double-click. Taps in the same room right after a payment or delete are ignored (`quietUntil`), and `ui.js` drops the second click (same spot, within 500 ms) when the first one opened or closed a sheet or called `screenMoved()`, because a pay or delete button or another room's input may now be under it. Call `screenMoved()` whenever a click changes what is under the pointer without opening a sheet. Browser scripts must wait that long before clicking the same spot.
- `sent` comes with `sentTotal`, the total at that moment; `isStale()` compares them to ask for a new slip.
- The toast is moved inside the open `<dialog>`, because a modal dialog makes everything outside it inert. It covers the bottom of a sheet, so don't use it when the next button to press is there (`backupHere()` reports on the button itself).
- A sheet closes on a backdrop click only if the press started on the backdrop (`pressed` in `ui.js`): dragging a selection out of an input also ends as a click on the `<dialog>`.
- WebKit deletes a site's storage after 7 days of browser use without a visit, unless it is installed. This ledger may be opened once a month, so keep the `#erasable` warning and its steps (`#install`).
- `#due` (time to open the next month) is painted by `render()` and when the app is shown again, never while typing readings: it would push the focused input down. For the same reason the list of rooms still missing a reading (`#ghi-end`) stays below the inputs. `history.scrollRestoration` is manual because a restored scroll position hid `#due` behind the header.
- Deployed copies of `SCRIPT` never update themselves, so keep it dumb: names, rows, formats and wording are decided in `push()` and sent. Changing `SCRIPT` means every owner must redeploy.
- `SCRIPT` must only write tabs ending in “ (Keyring)”, never delete a tab, have no `doGet`, and write every string as text (`plain()`): anyone holding the link can post, and a formula could read the other tabs. The link is a write-only secret; it lives in its own storage key and must stay out of backups. Sample data is never sent.
- The POST must stay `text/plain`: Apps Script cannot answer a CORS preflight. Text cells that could parse as a formula or date get a leading apostrophe (`cell()`).
- The slip PNG is made synchronously (`toDataURL`), since Safari only allows share/clipboard inside the click.
- Any new file the page loads must be added to `FILES` in `sw.js` (a test enforces it).
- From 62rem up, the month pager sits on the header row and the column names stick right below it. Both offsets in `style.css` assume the header is 4.1rem high.
- `--display` starts with "Keyring Figures" (lining digits only): Cormorant's default figures are old-style and `1` reads as `I`. The `font` shorthand resets `font-variant-numeric`, so don't rely on that instead.

## Security and privacy

- CSP: no inline scripts or styles; `connect-src` allows only the two Apps Script hosts (`/exec` redirects to `script.googleusercontent.com`). Any other network feature must widen it. Set styles from JS via CSSOM only.
- Room names and notes can come from an imported file: render through `el()`/`textContent`, never `innerHTML`.
- The repository is public. Never commit a real tenant spreadsheet, a backup, a Google web app link, or figures copied from the real sheet; when a real case becomes a test, change every number. `test/fixtures/bang-mau.xlsx`, `sample.js` and the screenshots in `docs/anh/` use invented numbers.
- Other sites under `giabao2610.github.io` share this origin and could read the ledger, so none of them may load third-party scripts. Keep `.nojekyll`: without it GitHub Pages renders `docs/*.md` with a default theme that loads a script from cdnjs.
