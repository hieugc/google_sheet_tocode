# Google Sheets → GitHub Direct Push

A bound Google Apps Script that publishes selected UTF-8 text files from one Google Sheet to one GitHub repository. It creates a single atomic Git commit for a batch using the Git Trees, Git Commits, and Git References APIs. No server or local Git installation is required.

## Target deployment

- Google Sheet: [`Github codes`](https://docs.google.com/spreadsheets/d/1szHvqM-qYXgOhqLvZxuRBFPHvh-unm3mPJ-BCq--xJM/edit).
- GitHub repository: [`hieugc/google_sheet_tocode`](https://github.com/hieugc/google_sheet_tocode)
- Default branch: `main`

## Install in Google Sheets

1. Open the target Google Sheet and choose **Extensions → Apps Script**.
2. Replace the contents of `Code.gs` with the repository's `Code.gs`; save.
3. In Apps Script Project Settings, enable **Show `appsscript.json` manifest file** and replace it with this repository's manifest. Save.
4. Run `setup()` once and grant the requested Google Sheets and external-request permissions. Return to the spreadsheet and reload it. The setup is idempotent and seeds `hieugc/google_sheet_tocode` / `main` into `SETTINGS` without overwriting non-empty values.
5. Create a GitHub fine-grained personal access token at <https://github.com/settings/personal-access-tokens/new>:
   - Resource owner: `hieugc`
   - Repository access: **Only select repositories** → `google_sheet_tocode`
   - Repository permissions: **Contents: Read and write**
   - Keep the token short-lived. Do not grant Workflows permission.
6. In the spreadsheet menu **GitHub → Set personal token**, paste the token. It is stored in the current user's Apps Script User Properties, not in cells. Each user who runs the script needs their own token.
7. Select **GitHub → Test connection**. This checks repository read access and the configured branch; it does not prove write access.

## Sheet tabs

`setup()` creates three tabs:

- `FILES`: `READY | PATH | ACTION | CONTENT | STATUS | COMMIT_SHA | UPDATED_AT`
- `SETTINGS`: `OWNER | VALUE` pairs for owner, repo, branch, commit message
- `HISTORY`: timestamp, repository, branch, result, commit SHA, message

The initial settings are prefilled with `hieugc`, `google_sheet_tocode`, `main`, and `Update source from Google Sheets`. Existing non-empty values are preserved.

## Publish files

1. Add one row per complete file in `FILES`.
2. `PATH` is relative to the repository root, e.g. `src/App.cs` or `README.md`.
3. `ACTION` is `UPSERT` to create/replace a file, or `DELETE` to delete an existing file (CONTENT must be blank).
4. Put the complete UTF-8 source in one `CONTENT` cell. It is a full-file replacement, not a line patch.
5. Tick `READY` only for rows to include.
6. Use **GitHub → Preview changes**, inspect the paths and contents, then **Push reviewed changes** and confirm.
7. On success, the batch becomes one Git commit; `HISTORY` stores its SHA and the processed rows are marked `PUSHED` / `NO_CHANGE`.

The preview is bound to the current file contents, repository settings, and branch HEAD. It expires after 30 minutes. Any changed content or changed remote HEAD invalidates the preview. The script never force-pushes and uses a document lock to prevent simultaneous pushes from the same spreadsheet.

## Safety and limits

- 1–100 files per commit; 45,000 characters per file; 500,000 characters total per batch.
- Text files only. Binary files, ZIPs, directories as independent objects, symlinks, submodules, `.git`, `.env*`, and `.github/workflows/*` are blocked.
- The script does not run build/tests before push. A GitHub Actions workflow runs the repository's unit tests after a push to `main` or for pull requests.
- Branch protection and repository rules still apply. The script does not bypass them.
- The token is stored in per-user Script Properties. Editors of the bound Apps Script project can modify code; only share the spreadsheet/script with trusted collaborators.
- Never put tokens, passwords, private keys, or other secrets in `CONTENT`.
- The GitHub API integration must be activated by running the script in the user's Google account with their own token. The GitHub repository write path can be verified separately from the Apps Script execution environment.

## Local tests

Requires Node.js 22 or newer:

```bash
npm test
```

The tests exercise validation, Git tree construction, conflict detection, non-force update behavior, no-op commits, and ambiguous network failure handling with a mocked GitHub API. They are not a substitute for a live Apps Script execution.
