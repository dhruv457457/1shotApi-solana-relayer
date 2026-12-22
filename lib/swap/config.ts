// All amounts are integer base units on Solana Devnet.
export const INPUT = 100_000n // 0.10 test USDC
export const FEE_LIMIT = 20_000n
export const WINDOW_MS = 10 * 60_000
export const WSOL = 'So11111111111111111111111111111111111111112'
export const DEVNET = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG'
export const CPMM = 'DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb'
export const AUTHORITY = 'CXniRufdq5xL8t8jZAPxsPZDpuudwuJSPWnbcD5Y5Nxq'

// Pinned Raydium Devnet CPMM pairs. Never accept instructions from a prompt or quote API.
export const pools = [
  {
    id: 'FeRts7d5DfXKXq1hGMkeiGEHayDdjsmSyJ41rHVcKo8t',
    config: '5Gt9qrPJ6FVe9VHtwF2W2JrFR6p9jmx4DxBkgfPdaApk',
    input: 'yuy43wAJF4LKQqS5G28ckHAXbeNYBgaaBqDdhrZgd3i',
    output: '4qkXenqkyjWo5MozQvQSBWMa7xoSQtojcy5Z7FkJfKzm',
    observation: '349AquiFdZDhnMNUNHepximG5JDsyskb5TKkifmMajYe',
  },
  {
    id: 'GoZmddUBTdiyRoGZSfxwX8p5ZNoVhDo42YN996JdDwoi',
    config: '5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy',
    input: '8DqEa86tbnLEg77DbkK59aEwobuGG9oDg7A3gZbq8yYd',
    output: '27BrJmur5Yyr3sdy3tahMEgmxHHfL37rZrbgG6UVDLWj',
    observation: 'CvAn1Ux7rgyNt5WJSZ7GSHm8h8LpJ9kZBxZ6qh1m3tM',
  },
] as const
export type Pool = (typeof pools)[number]
