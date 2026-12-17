# saudi-job-assistant — notes for Claude

A browser extension (Chrome / Edge / Firefox, Manifest V3) that helps job seekers in Saudi Arabia find jobs and apply. Several developers work on this repo, each with Claude, through branches or forks.

## Git workflow (any team size)

- **Never commit or push directly to `main`.** Every change goes through a Pull Request.
- Work on a dedicated branch named `<developer-or-feature>/<task-name>`, e.g. `abdullah/live-debug` or `feature/ui-cleanup`. If the session starts on `main`, create the branch before the first edit. Forks follow the same naming and open the PR against `main`.
- Keep each change scoped to the files the task needs. No drive-by reformatting, renaming or "cleanup" of unrelated code: it causes merge conflicts for everyone else.
- Pull / rebase from `main` before starting and before opening the PR.
- Releases are cut from `main` after merge by pushing a `vX.Y.Z` tag (`.github/workflows/release.yml`). Bump the version in both `src/manifest.json` and `package.json`.

## Architecture

- Vanilla JS, no bundler, **no external npm dependencies**. `npm run build` (`build.mjs`) copies `src/` to `dist/`.
- Every file is a classic script sharing the global `HA` namespace: `(function (g) { const HA = g.HA, ext = HA.ext; … })(globalThis);`. Storage goes through `HA.store` (`src/lib/util.js`).
- Load order matters. A new library goes into every list that loads it, in the same position:
  - `src/manifest.json`: `content_scripts[].js` and `background.scripts` (Firefox)
  - `src/background/sw.js`: `importScripts(...)` (Chromium); tests check it matches `background.scripts`
  - the `executeScript` file lists in `src/background/main.js`
  - `src/app/index.html` / `src/popup/popup.html`, when the pages use it
- **File registry:** whenever a file inside `src/` is added, renamed or deleted, update `src/data/files.json` (sorted). The in-app updater reads it, and `npm test` fails if it does not match `src/`.

## Safety rules (do not weaken)

Keep every rule in `src/lib/guard.js`, and the related checks in `lib/autofill.js`, `lib/apply.js`, `content/agent.js` and `background/agent.js`. The extension never automates any of these:
- passwords, OTP / verification codes, national ID / Iqama / passport numbers, IBAN / card numbers. One opt-in exception: «رموز التحقق من Gmail» (`settings.agent.gmailCodes`, off by default) lets the agent read the code or activation link a company site just e-mailed during a sign-up (`HA.gmail.findVerify`: only that employer's / site's e-mail, never a bank, Nafath / Absher, payment or account-security one), type it or open it, and keep nothing. SMS codes never. Passwords: see the company career-site sign-up rule below (`lib/vault.js`)
- consent boxes about fees, payment, a subscription, marketing or sharing data with others. An ordinary terms / privacy agreement box on a trusted site the agent ticks itself (decided by the repo owner: `CONSENT_RISKY` in `content/agent.js` decides which is which)
- captchas or other human checks
- account sign-in (the person signs in himself, except on a company careers site whose account the tool made, with the password from the vault), and sign-up anywhere except the one case below
- Company career-site sign-up (decided by the repo owner): when a job leads to an employer's own careers portal that needs an account and the person answered «ما عندي حساب» for that site, the agent may create the account: it fills the non-secret fields (name, the connected Gmail address, phone, city), the extension makes a strong password, different for each site, types it itself and keeps it only on this device, encrypted (`HA.vault`, AES-GCM with a non-extractable key; decided by the repo owner 2026-12-17, so it works in every browser and later sign-ins to that site are automatic). Never logged, never sent anywhere, never made for job platforms, government / Nafath / Absher or banks (`HA.vault.allowed`). The agent presses «Create account», reads the e-mailed code / link only with «رموز التحقق من Gmail» on, and records the site in «المواقع المسجّل فيها» (`portals`; the password stays in the encrypted vault, shown there only on the person's click). Never on Nafath / Absher / government, bank or payment sites, and never on the job platforms' own sign-in (LinkedIn, Bayt, Jadarat, …)
- Untrusted / fake company sites (`HA.plan.siteTrust` in `lib/plan.js`): a site that asks for a fee, payment or bank details, wants contact only by WhatsApp / Telegram, promises a guaranteed job, or sits on a free website builder, link shortener, IP / punycode address or plain http is a scam: the job is skipped before anything is typed. A site that is neither a known applicant-tracking system nor carries the company's name is «unknown»: no account is ever made there. Keep these checks
- the final submit / send, unless the user explicitly confirmed it: ticking the auto-apply consent box («فاهم إن الأداة تعبّي الطلبات وتقدّم عني») is that confirmation, so normal runs submit by themselves
- on LinkedIn: job applications are submitted and recruiter messages are sent automatically by default. The person can switch either off: «LinkedIn: أرسل الطلب عني» (`settings.apply.liSubmit === false`) and «يدوي» for messages (`settings.outreach.li.mode = "review"`). A Live Debug test run always stops before any send

"Stop Before Final Submit" (`settings.dev.dryRun`, ON by default) belongs to Live Debug and test runs only: it is shown only on the separate Live Debug page (`src/debug/index.html`), and only the quick URL test and runs started from that page read it. Normal runs never read it. The Live Debug log (`src/lib/devlog.js`) must never store sensitive values.

## Before finishing any task

Run both, and fix anything that fails:

```
npm test
npm run build
```
