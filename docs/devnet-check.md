# Refill on Solana Devnet

All nine transactions below reached finalized status with no on-chain error. Times are the local worker’s receipt times in UTC on 2026-12-22. Prices are specific to the test pools. Fees are observations from this run.

| UTC | Explorer receipt | Input USDC | Buyer fee | WSOL received |
| --- | --- | ---: | ---: | ---: |
| 18:27:06 | [Standard](https://explorer.solana.com/tx/5uF7iuEw7e65bGkt1VZtUFeTFD5LDDFKp9jeioP5f1QfSpEjswfgDDiU3EJGjbALXAMQRzoJTVrgh5bXJGxrBSdU?cluster=devnet) | 0.025 | 0.000005 SOL | 0.010631959 |
| 18:27:18 | [Relayer](https://explorer.solana.com/tx/2ftwzWUEMw8GVYnqRQBW6qtaNMC9kopeTHLuiyoG9vFna8UR7QtCNsK17et5u7w5FP3CUGK751zcsm2xadeuJw4t?cluster=devnet) | 0.035 | 0.01 USDC | 0.014857838 |
| 18:27:59 | [Agent budget enabled](https://explorer.solana.com/tx/UpsUhzDEsSv8yN6He9s7NquE6dodSRTZ3TAbVeXZCLq4EKbsg9SqoDwhnkKK9kSLaSg6j1guGVYqntuRNP1kaxo?cluster=devnet) | 0 | 0.01 USDC | — |
| 18:28:54 | [Swap 1 of 3](https://explorer.solana.com/tx/dixjq56zzvxfuYiNRhqFExZ5WHtYmRLDHVPU2X7hAdkfAjGBvgiF19YJWHyVfUTyUxpHkGm1VFar3FNtjBxyPRB?cluster=devnet) | 0.1 | 0.01 USDC | 0.042278964 |
| 18:28:54 | [Custom swap](https://explorer.solana.com/tx/2aiqbMykqchP6Y7r328nhLMeUN5ZbNj7TbnPuRAAmXinCT7MFe41JyAAodtX7cczk8xbrJ74tMJZyVR6yFbmnxpP?cluster=devnet) | 0.055 | 0.01 USDC | 0.023144754 |
| 18:28:55 | [Automatic refill](https://explorer.solana.com/tx/4nJwSYtFNfNJp1iD2hotpkkJFVto9ityunMqkL2JUpmhqxZUrocUw64Q35Vr1GdCr2Z6L6VyizynEzCNh1SAsUKm?cluster=devnet) | 1 | 0.01 USDC | — |
| 18:31:05 | [Swap 2 of 3](https://explorer.solana.com/tx/27BT2Y3GbQ9toQLko6AuFmXLBVFQsY9Fn6QxAdKFbPxLA4z5EZJXeyvoGzShWRECqjZJdDjz3wDDAeTftvXxK2rG?cluster=devnet) | 0.1 | 0.01 USDC | 0.042249975 |
| 18:33:14 | [Swap 3 of 3](https://explorer.solana.com/tx/3Fvh46XqecGFiAA6ypbgQdqZeyvsBNQuEAjCeMHMQms17M1Eafpi7fqVkKeG6TM2amTjTPKx8VjDv54gHGGVwBQZ?cluster=devnet) | 0.1 | 0.01 USDC | 0.042190338 |
| 18:34:40 | [Allowance revoked](https://explorer.solana.com/tx/4dvNoFW73mM4CUtfUtVLdDtcNH65hPkRg2sDMDkEFaFpPhGBZTcXkc32jmDZhoJF8hiR459BdoXMfdh7mqQKRETF?cluster=devnet) | 0 | 0.01 USDC | — |

## What the run demonstrated

- Standard used a separate SOL-funded owner. The zero-SOL buyer was blocked in Standard, then successfully signed a relayed swap without a delegate.
- The buyer granted 5 test USDC. Three plans shared one allowance. Pausing and stopping one plan left the others available to resume. A 0.055 USDC swap and a three-leg 0.10 USDC schedule completed. Each subsequent leg waited at least two minutes after the preceding receipt.
- A seven-day wallet report used two credits, bringing the balance from four to two. Auto-refill bought ten more for 1 USDC plus a 0.01 USDC fee. The new balance was 12.
- The four delegated swaps and one refill spent 1.405 USDC including fees, leaving 3.595 USDC of the allowance. Approval and revocation each cost 0.01 USDC separately. An over-budget request was rejected. A separate 20% output target expired without trading.
- The test buyer ended with 18.670516 Devnet USDC, zero native SOL, zero allowance and no delegate. The fee payer covered native network fees on the relayed transactions.

## Reproduce for a recording

Use the [three-mode walkthrough](../Readme.md#three-swap-modes). For the overlapping plans, enable swaps, credit packs and auto-refill on one 5 USDC budget. Use a separate Devnet USDC recipient. Start each of these prompts separately and review the total before selecting **Run with budget**.

1. `Swap 0.10 USDC every two minutes, three times`
2. `Swap 0.055 USDC now`
3. `Swap 0.05 USDC in 2 minutes`

Stop the third plan in **Activity**. With four credits, ask for a weekly wallet report to trigger the refill. Leave Next.js running through the last receipt. Revoke the budget and verify the wallet allowance.

## Test boundary

The live run used dedicated test signers and a separate SQLite database. Browser checks used a test wallet connection with signing disabled, live quotes, and replayed strategy data for the independent stop controls. Before recording, verify the embedded 1Shot Wallet’s passkey prompt and signature return for each mode on HTTPS. Only use test funds.
