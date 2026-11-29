# PesaBridge

Withdraw Testnet USDC from a Stellar wallet and see an estimated M-Pesa payout in Kenyan shillings. The USDC moves on
Stellar **Testnet**. The payout is Safaricom's Daraja **sandbox** or a labelled **simulator**. No real money moves.

## Run it

Needs Node 22.18 or newer.

```bash
npm install
npm run setup      # creates Testnet keys in .env and prepares the treasury
npm run build
npm start          # http://localhost:4010
```

`npm run setup` never overwrites a value that is already there. With no `DATABASE_URL`, an embedded Postgres is kept in `./data`.

To try it: Open app → Connect wallet → choose a Testnet wallet, or **Test wallet (this browser)** → Get test USDC → Review withdrawal → Sign and send.

## Choosing a payout outcome (simulator)

The last six digits of the phone number decide what happens.

| Number | Outcome |
|---|---|
| 712 000 001 | Success, about 5 seconds |
| 712 000 010 / 011 / 012 | Fails: account short / number not registered / above limit. USDC returned |
| 712 000 013 | Cancelled. USDC returned |
| 712 000 020 | Never answers. Sent to review after 10 minutes |
| 712 000 021 | Success after 60 seconds |
| 712 000 022 | Expired. USDC returned |
| 712 000 030 / 031 / 032 | Duplicate / out-of-order / forged callback |
| 712 000 033 | Wrong amount reported. Sent to review |

## Tests

```bash
npm test               # unit and integration, with a fake Stellar and a real embedded Postgres
npm run test:testnet   # end to end on Stellar Testnet; needs the app running with the simulator. Writes docs/TESTNET-RUN.md
npm run test:daraja    # one withdrawal through the Daraja sandbox; needs the app running with PAYOUT_PROVIDER=daraja
npm run typecheck
```

## Deploying

1. Neon is set up (below). On the host, set `DATABASE_URL`, `NEON_BRANCH_ID`, `NEON_FUNCTION_HOST_SUFFIX`, `NEON_REALTIME_URL` and `NEON_REALTIME_SECRET` from `.env`.
2. Set every variable in `.env.example`. `PUBLIC_URL` is the site's https address.
3. No scheduler is needed: the Neon Function sweeps. `POST /api/cron/sweep` with `Authorization: Bearer $CRON_SECRET` also works.
4. For Daraja, set `PAYOUT_PROVIDER=daraja` and restart the app. Results arrive at the Function. The server only ever
   talks to `sandbox.safaricom.co.ke`.

## Neon

`neon.ts` declares the database, Realtime and the `payouts` Function (payout results at a public address, and a sweep every 15 minutes).

```bash
neon login --profile pesabridge
npm run migrate                                      # schema, over the direct connection
neon deploy --profile pesabridge --env .env          # preview first: neon config plan --env .env
```

* Every 15 minutes is deliberate: every minute would keep the database awake and pass the Free plan's 100 compute-hours.
* The app's own timer runs only while someone is using it.
* Deploying the app elsewhere: set `PUBLIC_URL` and deploy again, so Realtime accepts that address.
* Never point `TEST_DATABASE_URL` at this database. The tests empty their tables.

## More

* [Architecture and edge cases](docs/ARCHITECTURE.md)
* [Test report](docs/TEST-REPORT.md)
* [Testnet run with public links](docs/TESTNET-RUN.md)
* Social links, contact email and reviews: `src/lib/site.ts`
* Flags: [circle-flags](https://github.com/HatScripts/circle-flags), MIT
