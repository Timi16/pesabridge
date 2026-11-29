# Testnet run

Run at 2026-11-29T14:30:18.699Z by `npm run test:testnet`. Wallet `GALYW2Y3TJWFGE6WHCLF6YRCLJN5N7JGZBFXODUINPF2NOM2DTSQUA2Z`, treasury `GAU7UDFTHLC666BEZXAVLPM3FICJPF3AZ2O37LTQD4VTBW3EHQJYSIPD`. Payouts by the simulator. Links are public Stellar Testnet records.

| Check | Result | Evidence |
|---|---|---|
| Wallet sign-in | Pass | wallet GALYW2Y3… |
| Replayed sign-in refused | Pass | HTTP 401 |
| Testnet USDC balance shown | Pass | 25.0000000 USDC |
| Rate and fee retrieved | Pass | 1 USDC = 130.3500 KES from CoinGecko, fee 13.04 KES, payout 1,290 KES |
| Amount "1,000" refused | Pass | Use a full stop for decimals, no commas |
| Amount "0.5" refused | Pass | The smallest withdrawal is 1 USDC |
| Amount "-1" refused | Pass | Use digits only, for example 10.50 |
| Amount "1e3" refused | Pass | Use digits only, for example 10.50 |
| Amount "9999" refused | Pass | M-Pesa pays at most 250,000 KES at a time |
| Request created with unique reference | Pass | PB-NDJHA44W0H |
| Verified on Stellar, not shown as paid | Pass | Processing, [6c580e325a…](https://stellar.expert/explorer/testnet/tx/6c580e325a04bb257b48457c2a11ce6fbf0534e35ee689ee0a45001fdce7b3bd) |
| Completed after the simulator reports success | Pass | PB-NDJHA44W0H, ledger 5987735 |
| Submitting twice changes nothing | Pass | [6c580e325a…](https://stellar.expert/explorer/testnet/tx/6c580e325a04bb257b48457c2a11ce6fbf0534e35ee689ee0a45001fdce7b3bd) |
| Failed payout returns the USDC | Pass | paid [0aa5485783…](https://stellar.expert/explorer/testnet/tx/0aa5485783a4f08b60201c3cbb5f59816e776c7ae7020e6c75cf4b2127f7b8a1), returned [5332e733d6…](https://stellar.expert/explorer/testnet/tx/5332e733d6a8edd9b9824ee4c6d7527acd4921e1500c56e68e047feac279be61) |
| Payout reported expired: returned | Pass | [adab57573d…](https://stellar.expert/explorer/testnet/tx/adab57573de055875f005a46498108047149949662db6dc1589c27ce13376ca0) |
| Duplicate callback processed once | Pass | 1 success event |
| Forged callback refused | Pass | HTTP 401 |
| Wrong reported amount goes to review | Pass | Reported 130 KES, expected 129 KES |
| Wrong amount on-chain: not applied, returned, request still open | Pass | payment [41174350b6…](https://stellar.expert/explorer/testnet/tx/41174350b6ad1356ed99d0843dd4793b4dcd38a56a4d0b357079486fda55b0ab) |
| Payment found by reference without the app (tab closed) | Pass | [f136500702…](https://stellar.expert/explorer/testnet/tx/f136500702fd8dd5ceb6491e3edcb195d6b7d73bdfc27f48d41e9611429b2ee8) |
| Second payment with the same reference never counted | Pass | [08401d89de…](https://stellar.expert/explorer/testnet/tx/08401d89deeabe8f56540c07503cd56ce2dc21226d30afefdba467103539872d) |
| Cancelled before sending; cannot be sent after | Pass | This withdrawal is already cancelled. |
| Records need a valid session | Pass | HTTP 401 |
| History lists every request | Pass | 8 requests |
