# Test report

Date: 29 November 2026. Evidence: `npm test` (66 tests), `npm run test:testnet` ([24 checks with public links](TESTNET-RUN.md)),
a browser run in Chrome, and a crash test.

| Required by the brief | Result | Evidence |
|---|---|---|
| Connect a supported Stellar Testnet wallet | Pass, with one limit | Albedo: connected through Stellar Wallets Kit, signed in, funded and paid, ending in a completed Daraja sandbox payout (`PB-NNEAKBZ06X`, `PB-T1C5EE7Z85`), with the browser's popup blocker on. Also the built-in test wallet. Extension wallets not yet tried by hand |
| Display Testnet USDC balance | Pass | Testnet run, browser |
| Enter a valid amount; invalid ones refused | Pass | Testnet run (5 invalid amounts), unit tests (14), browser |
| Retrieve rate and fees | Pass | Live rate from CoinGecko with a second source cross-checked. Fees are simulated and labelled |
| Payout calculated correctly | Pass | Integer arithmetic; 4,000 amounts checked to account for every cent |
| Request created with unique reference | Pass | Testnet run |
| Provider sandbox or test adapter processes the workflow | Pass | Daraja sandbox: one withdrawal paid end to end (below). Simulator: Testnet run |
| Stellar details associated with the request | Pass | Hash, ledger, time and eight checks stored; links in the Testnet run |
| Statuses updated correctly | Pass | All seven statuses covered by tests |
| Failed, expired, invalid and duplicate requests | Pass | Testnet run, integration tests |
| On-chain and payout kept distinct | Pass | Separate columns and sections. The database refuses `Completed` unless both are true (tested) |
| Complete workflow demonstrated | Pass | Browser run: success, failure with refund, no answer |
| Source, demo, report, setup, technical docs | Pass, with one limit | This repository. Demo runs locally; not deployed |

## Other results

* **Database.** The 66 tests pass on embedded Postgres. The 65 that existed then also passed on a real PostgreSQL 19 server.
* **Crash.** The server was killed (`kill -9`) while submitting. After restart, with nobody watching, the withdrawal was verified,
  the payout failed as scripted and the USDC was returned within 60 seconds. An earlier run showed a crashed process could block
  recovery for up to 120 seconds; the lock now lasts 30 seconds and a test covers it.
* **Browser.** No script errors. At 390px wide no page scrolls sideways. Session survives a reload.
* **Secrets.** Values from `.env` were searched for in the browser bundle, source and docs. None found.

## Neon

| Service | Proof |
|---|---|
| Postgres 18 | Schema applied over the direct connection; all 24 Testnet checks ran on it over the pooled one |
| Functions | Public health check 200; forged callback and outside scheduler call 401; simulator results delivered through it |
| Schedule | App killed, USDC paid from outside it. The 10:45 run verified it, requested the payout, received the failure and returned the USDC in 20 seconds |
| Realtime | A second browser polling every 30 seconds saw Initiated, Pending, Processing and Completed as they happened. One socket, query renewed each minute, another wallet sees nothing, 401 without sign-in |

Two bugs found while wiring it: list updates were ignored (the first test hid this by matching the wrong element), and a hidden tab stayed stale for up to 30 seconds. Both fixed.

## Bugs found by testing, now fixed

| Bug | Fix |
|---|---|
| A crashed process could delay recovery by 2 minutes | Lock shortened to 30 seconds |
| Leaving three reviews unfinished blocked new withdrawals | The oldest unsent request is closed to make room |
| A device clock running fast disabled signing | The server decides, not the device |
| Amount typed before connecting was lost | Kept |
| One unreadable payment could stop the sweep | Logged and skipped |
| A saved Stellar position older than its history never moved on | Continues from the oldest available |
| A payout request never confirmed stayed silent | Flagged for review, still retried |
| Success reported during the refund hold still refunded | Refund stopped and sent to review |
| Low contrast on faded decimals; plain 404; no security headers | Fixed. Automated accessibility scan (axe, WCAG A/AA) is clean on landing, withdraw, activity and review |
| Albedo's window, when the browser blocked it, left the app waiting forever | The app says the window was blocked, and the next press continues from the same step |
| One dropped database connection became an error for the user | Reads, and opening a transaction, are tried again. Writes are not, because they may already have been applied |
| Wallet kit woke MetaMask on load | Only Varial/Freighter, Albedo, xBull, Rabet, Hana and the test wallet are loaded |

## Known

* `npm audit` reports 29 advisories (11 high). The ones inspected sit inside Stellar Wallets Kit's own dependencies for wallets we do not load
  (WalletConnect, NEAR, Solana). The only offered fix is a forced breaking downgrade, so it was not applied.
* Withdrawals in review have no admin screen. They are visible to the user and recorded in the database.

## Daraja sandbox run, 29 November 2026

One withdrawal of 1 Testnet USDC to the sandbox test number (`npm run test:daraja`).

| Step | Evidence |
|---|---|
| Reference | `PB-EA7FRVD916` |
| Paid on Stellar Testnet | [cb0d56046d…](https://stellar.expert/explorer/testnet/tx/cb0d56046d9e5810494314a3b8a8b69c763e360a07c8c5e057741aaa62220188), ledger 5986814, confirmed again from Horizon |
| Request accepted by Daraja | 13:08:40 UTC, `AG_20261129_010010030ykf4bfi5dn2` |
| Result callback received by the Neon Function | 13:08:42 UTC, `ResultCode 0`, both conversation IDs matched |
| Amount | Quoted 129 KES, reported 129 KES |
| Sandbox receipt | `UKT030GLD3` |
| Final state | `Completed`: on-chain `verified`, payout `succeeded`, `simulated: false` |

### A payout Daraja refused

The same run from an app copy with an unknown initiator name, because the sandbox pays any well-formed number (a second number was tried and succeeded, `PB-CGN1J58SX0`).

| Step | Evidence |
|---|---|
| Reference | `PB-T6PBJ3VS5E` |
| Paid on Stellar Testnet | [5d36a8ae25…](https://stellar.expert/explorer/testnet/tx/5d36a8ae252bf5e3f7e3a114400e433806acb84c5f8fa6d3678d16e26c7f9a93), ledger 5986874 |
| Daraja accepted the request, then reported failure | `ResultCode 2001`, "The initiator information is invalid.", 1.4 seconds later |
| USDC returned | [002b264f1f…](https://stellar.expert/explorer/testnet/tx/002b264f1f128550e2d78185671cf669c8d032ad9bb08d2d8b892ad9d60fffb3), within 9 seconds, confirmed from Horizon |
| Final state | `Failed`, payout `failed`, refund `confirmed` |

This is Safaricom's sandbox. No shillings moved.

## Not verified

| Item | Why | What is needed |
|---|---|---|
| Daraja status query | Not needed in the run, because the result arrived. Built from documentation only | A payout whose result is lost |
| Extension wallets (Freighter/Varial, xBull, Rabet, Hana) | Need a person and an installed wallet | Connect each on Testnet and make one withdrawal |
| Hosted app | The website itself still runs locally | Follow the README |
| Screen reader pass, load test | Not done | |

Two provider attempts are recorded in [ARCHITECTURE section 2](ARCHITECTURE.md): Kotani Pay (services not enabled for the account) and the Stellar test anchor (withdrawals did not progress).
