# Refill

Refill is a Next.js workshop for conditional swaps and metered wallet tools on Solana Devnet. Use the same conversation for swaps and sample wallet research. Open **More examples** or type `help` for working prompts. The header shows your Devnet USDC balance and API credits. Open your wallet menu for transaction details. The original API credit lessons live at [/credits](https://localhost:3000/credits).

## Run locally

Use Node 22.17 or later in the Node 22 series. The sample uses Node's built-in SQLite support and a persistent Node process.

```sh
npm ci
npm run dev
```

Open https://localhost:3000 in a browser that trusts the local certificate. The embedded wallet needs HTTPS for passkeys. Connect 1Shot Wallet to buy credits or approve auto-refill using Devnet USDC.

## Three swap modes

Ask **Swap 0.15 USDC for WSOL now**. In the chat card, enter a positive test USDC amount with up to six decimal places, choose a mode and click **Show live quotes**. You need existing Devnet USDC and wrapped SOL token accounts. Review the pool, price floor, fees and total before signing. To compare modes without spending, use **Edit swap**.

| Mode | Who signs | Who pays the network fee | What to demonstrate |
| --- | --- | --- | --- |
| Standard | Wallet owner for each swap | Owner in SOL | Direct Solana RPC submission without a relayer or SPL approval |
| Relayer | Wallet owner for each swap | 1Shot in SOL, reimbursed in USDC by the owner | One signed transaction with a USDC fee and no delegation |
| Autonomous | SPL delegate after wallet approval | 1Shot in SOL, reimbursed in USDC from the allowance | Multiple schedules under one capped budget |

Use **Sign swap** for Standard and Relayer. In Autonomous, approve a single plan or open **Agent budget** and enable swaps to share a cap. Delays, price targets and repeats select Autonomous automatically. Switching modes only affects new quotes. It leaves running strategies and existing permissions alone.

### Code for the walkthrough

1. [Wallet](lib/1shot/wallet.ts) connects and signs a reviewed message. Follow `signSwap` for both manual modes.
2. [Public Relayer](lib/1shot/relayer.ts) discovers fee accounts, estimates the fee, submits the signed transaction and tracks the task. The swap builder adds the USDC payment instruction.
3. [Delegation](lib/1shot/delegation.ts) checks a shared budget or prepares one SPL approval. The worker can then sign eligible swaps within that allowance.

Set `DEFAULT_MODE` in [workshop.ts](lib/workshop.ts) to choose the starting tab. [Manual submission](lib/swap/manual.ts) verifies the exact signed message before sending. [The worker](lib/swap/agent.ts) verifies receipts for all three paths. See [the Devnet run and receipts](docs/devnet-check.md).

## Plan multiple tasks in chat

Try this in **More examples** or paste it as a list.

> Check my budget. Run three recurring swaps. Add a conditional swap. Show my weekly wallet activity and check auto-refill.

- Refill checks the current session for an active budget and displays the amount still available after scheduled swaps. It asks for missing details. Reply `0.10 USDC every 2 minutes` to finish the recurring draft.
- Click **Show live quotes**. Review the total and select **Run with budget** to start only that strategy. For a checklist, typing “yes” never starts a swap.
- Reopen **Plan**. Choose **Set details** on the conditional swap and try `0.05 USDC if SOL drops 3% within 8 minutes`. Review its quote separately. The target uses the best Devnet pool quote at preview time.
- Select **Run · 2 credits** for the wallet report. A complete report consumes two credits. Auto-refill only buys a pack when enabled and the balance reaches two credits or fewer. The planner never spends credits to force a refill.
- Use the expand icon to give the chat more space. The checklist belongs to the current conversation. After a refresh, use **Activity** for server-side strategies and receipts.

[Task routing](lib/agent/tasks.ts) handles known requests locally. [The planning hook](hooks/useTaskPlan.ts) can ask OpenRouter once per list to suggest read tools for an unclear data question. The model cannot authorize a swap or change a permission. The [checklist](components/agent/checklist.tsx) uses live worker state and receipts.

## Agent activity

Try “Swap 0.10 USDC every two minutes, three times. Meanwhile, show my weekly wallet activity.” Review live quotes and start the strategy separately from the 2-credit report. You can ask about prices, balances and wallet activity while multiple strategies run. After starting the first plan, try “Swap 0.05 USDC in 1 minute” and click **Run with budget**. Open **Activity** to stop either strategy independently. Future legs reserve their full cost, including relay fees. Cancelling releases the unsubmitted legs. The timer counts down to the next eligible check. The server still checks the minimum output, deadline and budget before submitting.

Open **Activity** for active jobs, pending transactions, available delegated budget and the latest 50 confirmed receipts. Totals cover all newly recorded receipts for this browser session, including verified relay fees. They exclude separate wallet fees. Pending reservations can reduce the budget before a receipt arrives. Chat posts new confirmations automatically. Keep the local server running.

## Try the chat tools

- **Show me the SOL chart** returns the latest Coinbase trade and an interactive hour of candles for free. Select a day or a week for 1 credit. Daily and weekly charts are snapshots. For local testing only, review market data redistribution rights before publishing.
- **Show my 7-day wallet report** offers a 2-credit scan of the connected Devnet wallet and its associated USDC account. It counts distinct confirmed signatures, including failures, for today and the preceding six UTC dates. USDC changes include verified fees. It scans up to 500 signatures per address and checks up to 24 successful USDC receipts. Partial reports are marked and free. Export the rows as CSV. Also supports 10 and 30 days.
- **Show my balances and the SOL price** lets OpenRouter choose multiple read tools. A single recognized request runs locally. [Tool selection and billing](lib/insights/execute.ts) run on the server. [The endpoint](app/api/tools/route.ts) streams newline-delimited events. [Cards](components/tools) render the results. Only the question goes to tool selection. No tool signs a transaction.
- Credits are the app's demo meter on public data. Use the header to open Credits. A single agent budget can cover each enabled action.

## Approve one agent budget

1. Connect 1Shot Wallet and open **Agent budget** in the header. Use the shield button on mobile. Each browser session holds its own Devnet signing key on the server.
2. Choose 1, 5 or 10 test USDC and 1, 8 or 24 hours. Select swaps, sample research, credit packs and optional auto-refill. Credit packs require a 5 or 10 USDC budget to cover fees. For research and credits, verify the merchant or enter a second wallet with an existing Devnet USDC token account. Its balance may be zero. Auto-refill may run immediately at two credits or less.
3. Confirm in the wallet. After the receipt verifies, choose **Run with budget** on each reviewed plan. Eligible actions use the same delegate, including each relay fee. Refill reserves each debit in SQLite before sending. A failed or uncertain submission stays reserved. See [budget policy](lib/budget.ts).
4. **Pause agent** blocks new submissions while the clock continues. Already submitted transactions can settle. **Change or renew budget** replaces the remaining amount and requires a signature. **Revoke in wallet** clears on-chain authority. Refill enforces time, merchant and permissions locally. The SPL delegate can transfer or burn up to the approved total, even after the app timer expires, if its secret is exposed. Revoke before clearing cookies or the database. Use dedicated Devnet wallets only.

## Run a conditional swap

Try `Swap every 2 minutes 3 times` or `Swap every 2 minutes 3 times if SOL drops 4% with max fee 0.015 USDC`. Each leg uses your chosen amount (default 0.10 USDC) plus the same quoted fee. One approval covers all 2–5 legs. The first leg starts on approval if the target is met. The next interval starts after each verified receipt. All legs use the original minimum and share an absolute deadline of at most 10 minutes. A fee change halts execution. An expired order can leave allowance to revoke.

1. Use a dedicated Devnet 1Shot wallet with an existing Circle USDC token account and enough test USDC for the swap and both fees. No native SOL is needed in that wallet. The wrapped SOL account must exist before the preview. If needed, run `npm run setup:wsol -- <buyer-public-address>`. The script prints the local rent payer when it needs Devnet SOL. Fund it using a [Devnet faucet](https://solana.com/developers/guides/getstarted/solana-token-airdrop-and-faucets), then rerun. The script pays for account creation with a separate Devnet-only key in the ignored file `credits.sqlite.swap-devnet`.
2. Type `Swap now` for a 99% output floor or `Wait for 5% more WSOL` for a 105% floor. Try `Swap in 2 minutes only if SOL drops 3% within 8 minutes` to combine timing and effective price. A 3% drop requires at least 1/0.97 times the original output. The [local parser](lib/swap/chat.ts) accepts whole percentages from 1 to 20 and whole minutes up to 10. Delay must be shorter than the deadline. After reviewing the plan, say `yes` or choose **Show live quotes**. A free preview simulates a provisional approval and swap with each of two fixed Raydium CPMM pools, then requests a relay estimate. The preview expires after two minutes.
3. Review the output floor, your own WSOL address, and the allowance of your selected amount plus the quoted swap fee (at most 0.02 USDC) per swap. The wallet separately charges for approval. Your USDC account can have only one SPL delegate. This app refuses to replace an existing one.
4. With a shared budget click **Run with budget**. Without a budget click **Approve once** and confirm in the wallet. The server starts the order clock when it receives approval, verifies the receipt and waits out any delay. It checks the two pools about every eight seconds until the deadline, with at most one submission for each scheduled swap. Refreshing a preview resets the price reference. It can still run if you close the tab. Keep Next running. The worker rejects a changed fee or allowance and reserves the order before broadcasting. Stop before submission to cancel that plan. Revoke a one-off allowance in chat or a shared permission under Agent budget.
5. Check the Explorer links. The output is **wrapped SOL**, held in your token account. The floor is encoded in Raydium's swap instruction. The server enforces the deadline, destination and pool list. SPL delegation alone limits only the amount. Treat this as a local test with unencrypted temporary keys.

### Live proof

A separate test buyer started with 0 native SOL. The [approval](https://explorer.solana.com/tx/2i7Wd8tzDPRLUJB9HTvEjT6WLDneH3Yhzw8fznmm2C54J4U24S23RHCX2w44rXruhukEgc1ESzZ7KrxW4hY9PWhN?cluster=devnet) granted 0.11 USDC, with a separate 0.01 USDC fee. The [delegated swap](https://explorer.solana.com/tx/uCumEwhZUzUi3TgGKvWtjmzMk93VYvKJmiFC4dDZosGbdVNSHKwPaSpb4wkciTXLDTLXt6E4sM8iKDtnmYNiPi8?cluster=devnet) exchanged 0.10 USDC for 0.026068863 WSOL, paid 0.01 USDC to 1Shot and left zero allowance. This was a Devnet example using a test key for the approval. The browser flow asks the embedded wallet to sign instead. Devnet prices do not represent mainnet.

Read [pool configuration](lib/swap/config.ts), [simulation](lib/swap/quote.ts), [transaction construction](lib/swap/transaction.ts), [worker](lib/swap/agent.ts) and [1Shot relay calls](lib/1shot/relayer.ts). No model or external research service can authorize a swap. The [OpenRouter planner](lib/swap/advisor.ts) can propose conditions for review.

## SOL market price and swap conditions

Ask “What’s SOL worth now?” for the last SOL/USD trade and its UTC timestamp from the [Coinbase Exchange ticker](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-ticker). The server rejects missing or stale prices. The chart also requests public candles. No wallet or API key is required. This price is informational.

“Compare both pools” checks Raydium Devnet using Solana RPC simulation. Pool addresses are pinned and quotes vary with pool balances. The worker uses those quotes for percentage conditions. “How can I customize a swap?” shows examples for a timer, a percentage target, or both. You sign a manual swap or explicitly start a strategy under a wallet-approved allowance. Exact USD triggers and open-ended schedules are unsupported.

## Optional OpenRouter chat

Set `OPENROUTER_API_KEY` in the ignored local `.env.local` file. The default `OPENROUTER_MODEL` is `openai/gpt-4.1-nano`. Restart Next.js after configuration. Never use a public key variable. Use a dedicated limited key before sharing the app.

Standard commands and wallet actions run without a model. For free-form messages the server retrieves relevant workshop notes and sends the prompt, up to four recent chat messages of 150 characters each, current strategy and any fresh preview amounts to OpenRouter. Keep secrets and addresses out of prompts. Try “Give it three minutes before starting, then buy wrapped SOL only if the price is down four percent. Give up at minute nine.” Request a preview, then select **Explain this quote**.

Only validated strategy fields can reach the planner. The model can suggest read tools. It has no signing tools. Replies are capped at 160 output tokens. The host pays for model requests, limited to 50 attempts per UTC day across this database. Chat uses no workshop credits. The separate wallet report feature uses its own OpenAI configuration.

## Check a real payment

Connect 1Shot Wallet and select your address in the header. Open **Activity & permissions** to check receipts and any remaining USDC allowance. The header refreshes every ten seconds while visible. Click the credit count to open the workshop.

[Activity](lib/insights/activity.ts) reads the latest five signatures for the associated Devnet USDC account and calculates each net change from its token balances. A verified 1Shot fee requires the current fee payer, the USDC receiver and a matching total debit. Click a row for the original receipt. Unavailable or failed records are counted separately. The report refreshes when the balance changes or when you click refresh. There is no charge to view it.

### Optional AI explanations

The app operator can add `OPENAI_API_KEY` to the server's ignored `.env.local` and restart Next.js. The default model is `gpt-4.1-mini`. Override with `OPENAI_MODEL` if needed. Never expose the key through a public environment variable. Visitors need no provider accounts. The host pays the provider for API use.

[Explain](lib/insights/explain.ts) calls the [Responses API](https://developers.openai.com/api/docs/quickstart) only after a visitor asks a question. The input contains the typed question, numeric balances, allowance and receipt facts. Keep secrets and addresses out of the question. The server removes wallet addresses, signatures and timestamps from the receipt data and sets `store: false`. The model has no signing tools. One complete explanation uses one existing session credit. If the agent workshop stage is active and auto-refill is enabled, spending credits can trigger its existing refill policy. This local demo allows up to 50 AI attempts per UTC day per database. Use account authentication and operator billing limits before a public deployment.

## Run the research agent

1. At [the home page](https://localhost:3000), type `Research the projects behind my holdings and value the portfolio.` Keep the budget at 1 USDC and select **Send**. Planning is free.
2. Review the proposed services. These are local simulations with invented prices. The providers receive neither your question nor your payment.

   | Service | Data | Devnet USDC |
   | --- | --- | --- |
   | Helius | Sample wallet holdings and activity | 0.15 |
   | Jupiter | Sample token prices and portfolio value | 0.05 |
   | Firecrawl | Local project summaries | 0.20 |

3. Use two separate Devnet wallets funded with [test USDC](https://faucet.circle.com/). If no merchant is configured, enter the **second wallet’s public address** as the service recipient. Otherwise expand the payment details to verify the configured recipient. Connect the first wallet through 1Shot. For shared permissions use the recipient configured in Agent budget.
4. **Run with budget** reuses an enabled research permission. Without a shared budget, **Approve & run** requests a fresh SPL Token delegate. The three calls total 0.40 USDC plus up to 0.05 per relay, so the maximum allowance is 0.55 USDC. Review separate approval and revocation fees in the wallet.
5. Leave the server running. Each successful submission has a Devnet Explorer receipt. For a one-off approval, revoke any leftover allowance before starting another task. Disconnecting the wallet does not revoke it.

### How the agent works

- [Planner](lib/research/planner.ts) uses a local nearest-neighbor text classifier. It maps short questions to a fixed set of services. It has no general chat or trading capability. Review the selection before approving.
- [Permissions](lib/research/permissions.ts) prepares approval and revocation messages. The token program limits the total amount. The server enforces which recipient, prices and services are allowed.
- [Runner](lib/research/runner.ts) checks the delegate, requests a fee quote, signs, reserves one payment in SQLite, and sends via [1Shot](lib/1shot/relayer.ts). It checks the receipt before calling the [local service](lib/research/services.ts). Uncertain submissions stop without an automatic resend. Check Devnet before trying again.
- [Worker](instrumentation.ts) checks active research tasks every three seconds. [Storage](lib/research/store.ts) keeps questions, results and unencrypted test delegate seeds in the server’s SQLite file. Use synthetic data and dedicated Devnet accounts. Never share the database. On-chain addresses, payments and order IDs are public.

## API credits walkthrough at /credits

Start with a wallet holding Devnet USDC and zero SOL. Buy a pack manually, then let a delegate buy the next pack.

| Step | Open | What to show |
| --- | --- | --- |
| 1 | [config.ts](lib/config.ts) | The pack price, refill threshold, allowance and fee cap. One USDC is `1_000_000n`. The mint, RPC and explorer are Devnet-specific. |
| 2 | [wallet.ts](lib/1shot/wallet.ts) | Follow `createWallet`, `getDevnetAddress` and `signAndSend`. The customer signs a purchase or approves a limited allowance. |
| 3 | [transaction.ts](lib/solana/transaction.ts) | Compare the token instructions in `buildCreditPurchase`. In `buildRefillTransaction`, the agent signs the payment and quoted USDC fee together. |
| 4 | [relayer.ts](lib/1shot/relayer.ts) | Walk through the four numbered calls. 1Shot pays SOL for the network fee. A task ID lets the agent check progress. |
| 5 | [agent.ts](lib/agent.ts) | Read `buyWithBudget` and `confirmPayment`. The server checks the allowance, reserves the order and waits for a matching Devnet receipt before adding credits. |

### Supporting code

| Location | Responsibility |
| --- | --- |
| [Dashboard](components/dashboard/credit-dashboard.tsx) | Opens checkout and activity. Wallet controls live in `components/wallet` and layout and dialogs live in `components/ui`. |
| [useCredits](hooks/useCredits.ts) and [useWallet](hooks/useWallet.ts) | Credit balances, payments and wallet sessions |
| [Client](lib/client.ts) and [API](app/api/credits/route.ts) | Prepare an order and retry interrupted receipt delivery without signing twice |
| [Orders](lib/orders.ts) and [Devnet](lib/solana/devnet.ts) | Check addresses, balances, delegation and spending limits |
| [Receipts](lib/solana/receipt.ts) and [database](lib/database.ts) | Validate transactions and credit each order once |
| [Types](types/type.ts) | Shared TypeScript definitions, grouped by feature |

## Record the credits walkthrough

Open [lib/workshop.ts](lib/workshop.ts). Keep exactly one stage uncommented. Restart the local server after a change so the background job and UI use the same lesson. Pause any live agent before changing lessons.

| Stage | Show on screen | Code to explain |
| --- | --- | --- |
| credits | Run a sample call, refresh and see the stored balance | [API](app/api/credits/route.ts), [SQLite](lib/database.ts) |
| purchase | Connect 1Shot, buy ten credits and open the Explorer receipt under Activity | [Wallet](lib/1shot/wallet.ts), [transfer](lib/solana/transaction.ts), [verification](lib/solana/receipt.ts) |
| agent | Approve a five-USDC budget with auto-refill enabled, use credits down to two and watch the refill | [Agent](lib/agent.ts), [relayer](lib/1shot/relayer.ts) |

All visual styling and motion live in [app/globals.css](app/globals.css). The shared dashboard renders only the actions for the selected stage.

## Credits workshop setup

1. Use two separate Devnet wallets with existing associated token accounts for Circle's Devnet USDC. Use the [Circle faucet](https://faucet.circle.com/) on Solana Devnet. The merchant needs an existing account because sponsorship covers transaction fees and account creation costs rent.
2. Provide the merchant wallet's public address in the checkout or set `NEXT_PUBLIC_MERCHANT_ADDRESS` in `.env.local`. Restart after setting it. To use your own Solana Devnet RPC, set `SOLANA_DEVNET_RPC` on the server.
3. Fund the buyer with more than one test USDC to cover fees. Click **Connect wallet**, unlock 1Shot and check the address. Click **Buy 10 credits**, check the merchant and choose USDC for fees. A confirmed 1 USDC transfer with a matching order memo adds ten credits once.
4. Open **Agent budget**, enable **Buy credit packs** and **Auto-refill**, then sign once. The Token Program limits total spending including relay fees. The server checks merchant, trigger and fee limit. A delegate can spend the allowance elsewhere if its key is exposed. Use dedicated test wallets.
5. At two credits or fewer the server attempts a purchase every eight seconds until it has a pending order. A successful purchase adds ten credits. Keep Next.js running if you close the tab. If the wallet or relayer declines a transfer, inspect the error before reauthorizing. Pause stops future attempts. Revoke removes the on-chain allowance and requires a wallet approval. Disconnecting or closing the browser leaves the allowance active.

## Scope

Local Devnet demo only. The session cookie identifies a browser's credits. Losing it loses access to its local history. The database stores test delegate seeds locally and is ignored by Git. Keep it private and revoke active allowances before clearing it. A deployment handling real funds would need protected signing infrastructure, durable account identity, rate limits, and a durable background worker.

Use `npm test`, `npm run lint` and `npm run build`. The tests use in-memory SQLite and mocked RPC receipts. Verify manual purchase, delegation, fee payment and revocation with dedicated Devnet wallets before recording.

[1Shot Wallet integration](https://1shotapi.com/.well-known/skills/1shot-wallet/SKILL.md) · [Solana sponsorship](https://1shotapi.com/docs/relayer/get-started/solana) · [Token delegation](https://solana.com/developers/docs/tokens/basics/approve-delegate)
