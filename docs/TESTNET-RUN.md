# Testnet run

Run at 2026-11-29T10:32:33.261Z by `npm run test:testnet`. Wallet `GARXGM54H6KQAPDBSFPIBUJRILKXEJOFH76OOA5NFEWVH5HA6DXEQ4RL`, treasury `GAU7UDFTHLC666BEZXAVLPM3FICJPF3AZ2O37LTQD4VTBW3EHQJYSIPD`. Payouts by the simulator. Links are public Stellar Testnet records.

| Check | Result | Evidence |
|---|---|---|
| Wallet sign-in | Pass | wallet GARXGM54… |
| Replayed sign-in refused | Pass | HTTP 401 |
| Testnet USDC balance shown | Pass | 25.0000000 USDC |
| Rate and fee retrieved | Pass | 1 USDC = 130.3500 KES from CoinGecko, fee 13.04 KES, payout 1,290 KES |
| Amount "1,000" refused | Pass | Use a full stop for decimals, no commas |
| Amount "0.5" refused | Pass | The smallest withdrawal is 1 USDC |
| Amount "-1" refused | Pass | Use digits only, for example 10.50 |
| Amount "1e3" refused | Pass | Use digits only, for example 10.50 |
| Amount "9999" refused | Pass | M-Pesa pays at most 250,000 KES at a time |
| Request created with unique reference | Pass | PB-6MW73PE6ZH |
| Verified on Stellar, not shown as paid | Pass | Processing, [d4d26a163b…](https://stellar.expert/explorer/testnet/tx/d4d26a163b07a4541b793774ddf0e315201f7720588e2f9d99d7599b5930200b) |
| Completed after the simulator reports success | Pass | PB-6MW73PE6ZH, ledger 5984885 |
| Submitting twice changes nothing | Pass | [d4d26a163b…](https://stellar.expert/explorer/testnet/tx/d4d26a163b07a4541b793774ddf0e315201f7720588e2f9d99d7599b5930200b) |
| Failed payout returns the USDC | Pass | paid [5f93c8087a…](https://stellar.expert/explorer/testnet/tx/5f93c8087a99d92d3ebaa6c0ffd456746cc155b70daf14e68fe7ae4fc6ce0eec), returned [63ee7fe711…](https://stellar.expert/explorer/testnet/tx/63ee7fe711ed9fcac0ad94cdb22d2f006e8c7e14dc67601b1f152bf60ff34205) |
| Payout reported expired: returned | Pass | [12ea439b74…](https://stellar.expert/explorer/testnet/tx/12ea439b7485774ff163acbac0acefc6ee698cd21d8b57fa7b3e7da32b6c734c) |
| Duplicate callback processed once | Pass | 1 success event |
| Forged callback refused | Pass | HTTP 401 |
| Wrong reported amount goes to review | Pass | Reported 130 KES, expected 129 KES |
| Wrong amount on-chain: not applied, returned, request still open | Pass | payment [75fddfa05e…](https://stellar.expert/explorer/testnet/tx/75fddfa05ebf417760eae41c8cd8eae0b20389757c3831fcec5a9c0d93fe3b17) |
| Payment found by reference without the app (tab closed) | Pass | [10932bf629…](https://stellar.expert/explorer/testnet/tx/10932bf6290a79a0a39b962fd98ca4f11b68f92d1ff6247b838afd450315215d) |
| Second payment with the same reference never counted | Pass | [8c8b2460bf…](https://stellar.expert/explorer/testnet/tx/8c8b2460bfa0ef0072ef509c05fd0bc839835c2964626fa03ce8b055932e1993) |
| Cancelled before sending; cannot be sent after | Pass | This withdrawal is already cancelled. |
| Records need a valid session | Pass | HTTP 401 |
| History lists every request | Pass | 8 requests |
