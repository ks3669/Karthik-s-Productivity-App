# Private account storage

A signed-in account's workspace lives in the open tab's memory. Only changes that have not
been uploaded are saved in the browser, encrypted, and they are deleted after upload. The
key is stored online in `account_private.device_keys`, is held in memory while the app is
open, and is deleted with the account. Copies left on any device then cannot be opened.

| What | Where |
| --- | --- |
| Synced account data | Memory of the open tab (`accountMemory.ts`) |
| Changes not uploaded yet | localStorage, or IndexedDB when it is full, encrypted (`accountStore.ts`) |
| Search index, category memory, shared-note search text | IndexedDB, encrypted |
| Private data of an account with a vault | Encrypted with the vault first, then with the account key |
| Guest work | Unchanged, readable in the browser (`deviceStore.ts`) |

Still readable on the device: account ids, the names of saved keys, the last colour theme,
the light or dark choice per page, and the vault's passphrase-protected keyring.

## Release order

1. Run `bash supabase/tests/run-contributions.sh` and the CI browser checks.
2. Run `supabase/account-storage.sql` in the Supabase SQL Editor. It adds a table and a
   function and changes no existing data. The current app ignores both.
3. Release the app through the existing GitHub workflow.

If the app is released first it still works, but it cannot protect unsent changes. It shows
a sync warning, keeps old copies, and asks before closing a tab with unsent changes.

## What happens to existing data

- On first open, unsent work is merged and uploaded. Anything missing online is uploaded too.
  The readable copy is deleted only once the work is encrypted or uploaded.
- Readable copies of other accounts are deleted right away if they were uploaded. Work that
  was never uploaded stays for its owner for 30 days after the update first runs, or after
  the account's last use here. Then every trace of that account is removed.
- Clean-up can only run when the app is opened in that browser.
- Tabs still running the old version are signed out first, so they cannot write or misread copies.

## Rollback

Roll back the app only. It downloads the workspace again. Unsent changes saved by the new
version wait, encrypted, until it returns. Leave the SQL in place. The undo script is for
permanent removal and makes those unsent changes unreadable.

## Usage

One extra request of about 200 bytes per app start or sign-in, and one row of under 200 bytes
per account. Downloads do not grow: the app already downloaded the full workspace at start.

## Limits

- Someone who controls an unlocked, signed-in browser can read what is on screen or in memory.
- Database administrators can read the device key. It protects against leftovers on devices,
  not against the service itself. The optional vault does that.
- Work that was never uploaded is lost if the browser clears its own storage. Safari can do
  this after seven days without a visit.
