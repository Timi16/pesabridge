# PesaBridge architecture

Prototype: withdraw Testnet USDC on Stellar, receive an *estimated* KES payout through M-Pesa, where the
payout is handled by a provider sandbox or a labelled simulation. No real USDC, KES or M-Pesa movement.

Status: built. See the [test report](TEST-REPORT.md) for what has and has not been verified.

## 1. The rule everything follows

**A fact is shown as true only by the party that can prove it.**

| Leg | Proved by | What we may say |
|---|---|---|
| USDC left the user's wallet | Stellar Testnet, read by our server | "Verified on Stellar Testnet" |
| KES reached M-Pesa | Nobody. The provider or simulator only reports it | "Reported by sandbox" or "Simulated" |

They are separate columns in the database. `Completed` requires both, and a database CHECK constraint
enforces it, so a code bug cannot show a completed payout that was only initiated.

## 2. Provider decision

**Safaricom Daraja sandbox (M-Pesa B2C)**, with a simulator behind the same interface.

**Limitation to document.** Daraja is M-Pesa's payout sandbox, not a crypto off-ramp, and knows nothing about Stellar.
PesaBridge receives and verifies USDC in its own Testnet treasury, then asks Daraja for the KES payout.

| Part | Handled by | Label in the app |
|---|---|---|
| Receive and verify USDC | PesaBridge treasury + Horizon | Verified on Stellar Testnet |
| USDC → KES rate | Public FX sources (CoinGecko, second source as fallback) | Live reference rate |
| Fees | PesaBridge configuration; Stellar fee from Horizon | Simulated fee / network fee |
| Payout | Daraja `POST /mpesa/b2c/v3/paymentrequest` | Reported by Daraja sandbox |
| Failure scenarios | Simulator | Simulated |

**Providers tried, 2026-11-29**

| Provider | Result |
|---|---|
| Kotani Pay | Key authenticates; wallet, rates, customers and payout status return 403 "service is not enabled for this account" |
| IntaSend | Sandbox signup is "Request access", reviewed by their team. Not pursued |
| Stellar test anchor | Login and request creation worked; two withdrawals stayed `incomplete`; price endpoint returned 502. USD/CAD only, 1–10 USDC |
| Safaricom Daraja | Token issued; one KES 10 B2C request to the test number accepted (`ResponseCode 0`). On 29 November 2026 a full withdrawal completed: 129 KES, result callback received, receipt `UKT030GLD3` |

**Daraja behaviour that shapes the design** (from its documentation)

* The immediate reply only means "accepted". The result arrives later at `ResultURL`.
* If our server is unavailable the result is **discarded**, not retried. A lost callback is expected, so a payout
  with no result triggers a Transaction Status query, whose answer is also delivered by callback.
* Callbacks are **not documented as signed**. We use an unguessable token in the callback URL per payout, match both
  conversation IDs and the amount, and check Safaricom's published source addresses where the host exposes them.
* A repeated `OriginatorConversationID` is rejected as duplicate, so the withdrawal reference (under 20 characters)
  is used as that ID and a retry should not pay twice.
* Tokens last about an hour. `SecurityCredential` is the initiator password encrypted with Safaricom's sandbox
  certificate. That certificate expired in 2016 but is still the published one, so it is pinned as a file.
* Payout limits: KES 10 to 250,000.
* B2C cannot be reversed through the API.

`PAYOUT_PROVIDER=simulator|daraja`. The server refuses any Daraja host other than `sandbox.safaricom.co.ke`.

**Simulator.** Same interface and Daraja result format, real HTTP callbacks. Outcome chosen by phone ending:

| Ends with | Outcome |
|---|---|
| 000001 | Success, about 5s |
| 000010 / 11 / 12 | Fails: insufficient balance (1) / unregistered customer (2040) / limit (3) |
| 000013 | Provider reports Cancelled |
| 000020 | Never answers |
| 000021 | Success, about 60s |
| 000022 | Provider reports Expired |
| 000030 / 31 / 32 | Duplicate / out-of-order / forged callback |
| 000033 | Reports the wrong amount |

## 3. Components

One Next.js app. Route handlers are the backend; there is no separate server project.

```
 Browser (React pages)          Next.js route handlers (Node runtime)        External
┌────────────────────┐        ┌───────────────────────────────┐
│ Connect wallet     │ signed │ /api: auth, quotes,           │
│ Quote and review   │ login  │       withdrawals             │
│ Sign               │◀──────▶│ advance(id): verify, pay out, │──▶ Horizon Testnet
│ Track and history  │  poll  │       expire, refund          │──▶ Daraja sandbox
└────────────────────┘        │ /api/webhooks/payout          │◀── result callback
                              │ /api/cron/sweep               │◀── external scheduler
                              └──────────────┬────────────────┘
                                             ▼
                                   Postgres (Neon): records + audit log
```

On Neon, the `payouts` Function receives payout results at a public address and sweeps every 15 minutes; Realtime tells open pages when a withdrawal changes, and they fetch the details through the session-checked API. Otherwise there is no background process. `advance(id)` moves one withdrawal forward by whatever is currently possible. It is
called by status polling, by webhooks and by the sweep. The sweep also reads treasury payments from the saved cursor
and advances every unfinished withdrawal, so a closed tab only delays progress until the next run.

Several copies may run at once, so:

* `advance` locks its withdrawal row (`SELECT … FOR UPDATE`), and transitions are conditional updates.
* Network calls are not made while holding the lock: claim a lease, commit, call, then record the result.
* The sweep takes one lease. The treasury's sequence number is used under its own lease, one refund at a time.
* The simulator stores `settle_at` and delivers its callback during the next `advance` after that time.

| Choice | Reason | Cost |
|---|---|---|
| Next.js only, on Vercel | One project to build and deploy | Updates wait for a poll or the sweep |
| Postgres (embedded PGlite when no `DATABASE_URL`) | Serverless has no lasting disk; row locks, UNIQUE and CHECK enforce money rules | External service when deployed |
| External scheduler, shared secret | Hosting plan may limit cron frequency | One more setup step |
| Stellar Wallets Kit | Freighter (now listed as Varial), Albedo, xBull and others | Larger bundle |
| Login by signed challenge (SEP-10 style) | History contains phone numbers; an address alone must not unlock it | One extra signature |
| Server builds the transaction | Hash known before submission; altered transactions rejected | Server trusted for the build |

Secrets (`DARAJA_*`, treasury key, `DATABASE_URL`, cron secret) are server-only and never prefixed `NEXT_PUBLIC_`.

## 4. Withdrawal flow

1. **Connect.** Wallet signs a one-time challenge. Server checks account, trustline, USDC and XLM.
   Missing items get a fix: Friendbot, trustline, or a Testnet DEX swap (about 15.6 XLM for 10 USDC when checked).
2. **Quote.** Amount in, rate + fees + estimated KES out. Valid 5 minutes, single use.
3. **Review and create.** Server issues reference `PB-XXXXXXXXXX`, stores the record and builds a transaction to
   the treasury with the reference as memo and the deadline as its time bound. → **Initiated**
4. **Sign and submit.** Server compares the signed hash with its own, saves it, then submits. → **Pending**
5. **Verify.** Server re-reads the transaction and checks: succeeded, recipient, not a self-payment, asset code
   *and issuer*, memo, ledger time, amount, payer. Stellar is final in one ledger. → **Processing**
6. **Pay out.** Request queued in the same database transaction as verification, so it is sent once per
   reference even after a crash.
7. **Track.** Webhook or poll updates the payout. → **Completed**, or **Failed / Expired / Cancelled** plus a
   Testnet refund of the USDC.

## 5. States

| From | Event | To |
|---|---|---|
| Initiated | Signed transaction accepted | Pending |
| Initiated | User cancels | Cancelled |
| Initiated, Pending | Deadline passed, transaction never landed | Expired |
| Pending | Rejected, not in a ledger | Initiated (rebuild) |
| Pending | In a ledger but failed | Failed |
| Initiated, Pending | Payment verified on Stellar Testnet | Processing |
| Processing | Provider reports success | Completed |
| Processing | Provider reports failed / expired / cancelled | Failed / Expired / Cancelled, then refund |

| Column | Values |
|---|---|
| `status` (derived) | Initiated, Pending, Processing, Completed, Failed, Expired, Cancelled |
| `onchain_status` | none, submitted, rejected, failed, verified |
| `payout_status` | none, queued, requested, processing, succeeded, failed, expired, cancelled, review |
| `refund_status` | none, pending, submitted, confirmed, failed |

A failed payout with refunded USDC stays **Failed**, with the refund hash shown beside it.

## 6. Data

| Table | Purpose | Key constraint |
|---|---|---|
| `quotes` | Rate, source, fees, expiry | Used once |
| `withdrawals` | One row per request | `reference`, `quote_id`, `tx_hash` unique; (wallet, idempotency key) unique |
| `deposits` | Every USDC credit to the treasury, matched or not | `tx_hash` primary key |
| `refunds` | Signed XDR and hash stored before sending | One per deposit |
| `provider_events` | Every callback, including rejected ones | Dedupe key unique |
| `withdrawal_events` | Append-only history with source: user, stellar, provider, simulator, system | Never updated |
| `sessions`, `challenges`, `cursors`, `leases` | Login, sweep position, locks | Challenge used once; lease has an expiry |

## 7. API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/challenge`, `/api/auth/verify` | Wallet login |
| GET | `/api/account` | Balances and readiness |
| POST | `/api/testnet/prepare` | Trustline and test-USDC transaction |
| POST | `/api/quotes` | Rate, fees, estimate |
| POST | `/api/withdrawals` | Create (idempotency key required) |
| POST | `/api/withdrawals/:id/submit` | Submit signed transaction |
| POST | `/api/withdrawals/:id/rebuild`, `/cancel` | Recover or cancel before landing |
| GET | `/api/withdrawals`, `/api/withdrawals/:id` | History and timeline |
| POST | `/api/webhooks/payout/:provider/:token` | Result and timeout callbacks |
| POST | `/api/cron/sweep` | Scheduled sweep (shared secret) |
| GET | `/api/health` | Network, last sweep, provider mode |

## 8. Edge cases

### Amounts and recipient
| ID | Case | Handling |
|---|---|---|
| M1 | Rounding | Integers only. Payout rounds down, fees round up |
| M2 | `1e3`, `-1`, `1,000`, 8 decimals, blank | Rejected with a specific message |
| M3 | Too small / above M-Pesa limit | Limits applied to the KES payout; configurable |
| M4 | M-Pesa pays whole shillings | Floored; rounding shown |
| M5 | Fees exceed amount | Quote refused |
| M6 | Phone formats `07`, `01`, `+254`, spaces | Normalised; others rejected; masked in lists |
| M7 | Number not on Safaricom | Cannot be known from the prefix (portability); provider decides |

### Wallet
| ID | Case | Handling |
|---|---|---|
| W1 | Account missing / no trustline / not authorised | Detected with a fix |
| W2 | USDC locked in offers | Spendable = balance − selling liabilities |
| W3 | Too little XLM above reserve for the fee | Blocked before signing |
| W4 | Wallet on Mainnet | Checked before signing; signature would not match anyway |
| W5 | Signature declined or popup closed | Stays Initiated; retry |
| W6 | Transaction altered | Hash mismatch, rejected |
| W7 | Wallet account switched mid-flow | Session bound to one address |
| W8 | Contract (C…) wallet | Explained as unsupported |
| W9 | Multisig | Login checks signer weights; insufficient signatures mapped to a clear error |
| W10 | Balance spent between review and submit | `op_underfunded` → Failed |

### Stellar
| ID | Case | Handling |
|---|---|---|
| C1 | Timeout on submit | Hash already saved; poll it; resending the same XDR is safe |
| C2 | In ledger but failed | Failed, hash kept |
| C3 | Rejected, not in a ledger (bad sequence…) | Back to Initiated; rebuild |
| C4 | Two withdrawals share a sequence number | Second rejected → rebuild |
| C5 | Tab closed after submitting | Next sweep continues it |
| C6 | Same transaction seen by submit, poll, webhook and sweep | Primary key; applied once |
| C7 | Second payment, same reference | Recorded as duplicate, refunded |
| C8 | Fake USDC | Issuer check |
| C9 | Wrong amount or payer | Not applied; refunded; request stays open |
| C10 | Stranger sends dust with someone's memo | Recorded; cannot fail the request; not refunded below 0.01 |
| C11 | No or unknown memo | Stored as unmatched; never matched by amount |
| C12 | Several operations, path payment, contract transfer, fee bump | Net USDC credit over the whole transaction |
| C13 | Horizon down at the deadline | Expire only after reading past the deadline |
| C14 | Paid on time, seen late | Ledger time decides |
| C15 | Paid after expiry or cancellation | Refunded |
| C16 | Testnet reset or history pruned | Cursor reset; old hashes shown as no longer checkable |
| C17 | 429 from Horizon | Back off, honour Retry-After |

### Payout provider
| ID | Case | Handling |
|---|---|---|
| P1 | Duplicate callback | Deduped by body and by (reference, status); transitions idempotent |
| P2 | Out of order | Intermediate never overwrites final |
| P3 | Forged or replayed callback | Unknown token, or IDs/amount not matching → rejected and logged |
| P4 | Unknown reference | Stored, ignored, 200 |
| P5 | Success before Stellar verification | Stored, refused |
| P6 | Payout request times out | Never assumed failed: retry with the same ID; "duplicate" means already created |
| P7 | Never settles, or result lost | Transaction Status query, then review flag. No automatic refund, as it may still pay |
| P8 | Conflicting results | First verified final result stands; a later different one is a conflict flag |
| P9 | Payout fails | Short hold for a conflicting result, then refund |
| P10 | Reported amount differs | Review, not Completed |
| P11 | Rate source down, stale or absurd | Fallback, sanity band, otherwise refuse to quote |
| P12 | Quote expired, reused or another wallet's | Rejected |
| P13 | Crash while refunding | Stored XDR resent; new one built only after the old one's deadline passes unused |
| P14 | Refund impossible, or treasury short of XLM | Refund failed, review flag |
| P15 | Our callback handler errors | Raw body is stored before processing; a lost one falls to P7 |

### Security and operation
| ID | Case | Handling |
|---|---|---|
| S1 | Double click or retry | Idempotency key; same key with different body → 409 |
| S2 | Reading another user's records | All queries filtered by signed-in wallet |
| S3 | Replayed login challenge | Single use, 5 minutes |
| S4 | Cancel during payment | Cancel only before submission |
| S5 | Request flooding | Rate limits; cap on open requests |
| S6 | Mainnet or production provider configured | Server refuses to start |
| S7 | Function killed at any step | Work resumed from database state after the lease expires (30s sweep, 45s withdrawal, 60s treasury) |
| S8 | Two requests advance one withdrawal | Row lock and lease; payout sent once per reference |
| S9 | Sweep called by a stranger | Shared secret, compared in constant time |
| S10 | Scheduler stops | Health shows last sweep; page polling still advances open requests |

## 9. Dashboard

One page after connecting: balance, withdrawal form, history. Each withdrawal opens a two-lane timeline,
**Stellar Testnet** (hash, ledger, explorer link) and **M-Pesa, simulated/sandbox** (provider reference, reported
status). A permanent banner states Testnet and the active provider mode. Errors say what happened and what
happens to the USDC.

## 10. Build order

| # | Phase | Done when |
|---|---|---|
| 1 | Money, references, verifier | Unit tests cover M and C verification cases |
| 2 | Database, login, quotes, create | Request created with unique reference |
| 3 | Submit, sweep, expiry | Real Testnet payment reaches Processing |
| 4 | Simulator, webhooks, payouts | Every test number reaches its expected status |
| 5 | Refunds | Failed payout returns USDC on Testnet |
| 6 | Dashboard | Full flow in a browser |
| 7 | Daraja adapter | Contract tests, plus a deployed run that receives a real result callback |
| 8 | Test report, setup guide, demo | Every item in the brief's section 4 has evidence |

## 11. Decisions

| Decision | Outcome |
|---|---|
| Daraja instead of a crypto off-ramp | Confirm with the client; evidence of alternatives is in section 2 |
| Refund USDC when payout fails | Yes; otherwise failure strands the user's funds |
| Hosting | Not deployed yet. Planned: Vercel + Neon Postgres + external scheduler, or one always-on host |
| Built-in test wallet | Yes, Testnet only, so reviewers need no extension; real wallets remain primary |
