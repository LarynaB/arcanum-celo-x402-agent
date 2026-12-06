# Arcanum Celo x402 Radar Agent

**Bounded, revocable autonomous x402 market-intelligence payments on Celo Mainnet — powered by Altana Smart Agentic Wallets, ERC-8004 (`#10278`), and ERC-8021 attribution (`celo_f15a73f8eb27`).**  
Built for the **Celo "Agents Open for Business" Hackathon (Dec 2026)**.

## Reproduce the Altana flow

- **Named User & Job:** **Raalyn** (crypto trader / LP desk operator) runs an autonomous Long-Tail Radar desk that pays `0.01 USDC` per on-demand DEX pool risk scan without exposing her treasury key.
- **Key Custody & Authority:** **Raalyn** holds the Altana smart wallet owner/admin key (`CELO_ALTANA_OWNER_KEY` in gitignored `secrets/.env`) for persistent wallet **`0xa814d076B5Be618B783A39C9791D3b7be75Ac960`** and explicitly grants + revokes scoped session keys (`0.05 USDC/day` spend cap, allowlisted only to Celo USDC `transfer(address,uint256)`, `24h` expiry).
- **x402 + Guaranteed Revocation:** [`altana/run_altana_flow.mjs`](altana/run_altana_flow.mjs) reuses `0xa814...c960`, calls `/api/scan?mode=trending` via Altana's `fetchWithX402` (`HTTP 402` → session-key EIP-3009 authorization → `HTTP 200` with 10 live pools), settles `0.01 USDC` on-chain to agent wallet `0xcE0dA0948d8fA0B7f91114556402Ea4Fd8750162`, and wraps execution in `try / finally` so `revokeSession` always runs.

```bash
# Terminal 1: start the x402 radar server (PAY_TO_ADDRESS defaults to 0xcE0d...0162)
cp .env.example .env && python3 server.py

# Terminal 2: run the Altana session-key flow (reuses persistent wallet 0xa814...c960)
cd altana && npm install && node run_altana_flow.mjs
```

- **Latest Verified Celo Mainnet Run (`celo.blockscout.com`):**
  - **Grant Session Key:** [`0xa89a94c0ed8e28796a38bfe3e62aedf8c258e8b51ff6d13b4209f6368ba31e07`](https://celo.blockscout.com/tx/0xa89a94c0ed8e28796a38bfe3e62aedf8c258e8b51ff6d13b4209f6368ba31e07) (`status=ok`, block `84652864`)
  - **x402 Scan + 0.01 USDC On-Chain Payment (`HTTP 200`, 10 pools):** [`0x739548454748fa9afc8af9f4df92e798d011ec4b35410508b1db35c3dde40d8c`](https://celo.blockscout.com/tx/0x739548454748fa9afc8af9f4df92e798d011ec4b35410508b1db35c3dde40d8c) (`status=ok`, block `84652881`)
  - **Revoke Session Key (`try/finally`):** [`0x838151ca7903b0b4a576a2a445fde3bc101abfc1eb24d50c3ab1212fe45712d4`](https://celo.blockscout.com/tx/0x838151ca7903b0b4a576a2a445fde3bc101abfc1eb24d50c3ab1212fe45712d4) (`status=ok`, block `84652885`)
  - **Product Review Issue:** [altananetwork/altana-sdk#196](https://github.com/altananetwork/altana-sdk/issues/196)

## Overview
This autonomous service exposes live DEX pool risk & momentum scans behind **HTTP 402 (`x402 v2`)** machine payments settled in **Celo Mainnet USDC / cUSD** (`eip155:42220`), with on-chain ERC-20 `Transfer` receipt verification, single-use replay protection, and an **ERC-8004** Agent Identity manifest at `/.well-known/agent-card.json`.

## Quickstart
```bash
cp .env.example .env
# Set PAY_TO_ADDRESS (your Celo Mainnet address) and optional ERC8004_AGENT_ID
chmod +x run.sh
./run.sh
```
Open `http://localhost:8010` or test the x402 challenge directly:
```bash
curl -i http://localhost:8010/api/scan?mode=trending
# Returns HTTP 402 Payment Required with Celo Mainnet USDC challenge
# After sending payment on Celo Mainnet, retry with:
curl -H "X-PAYMENT-TX: 0x<your_celo_tx_hash>" http://localhost:8010/api/scan?mode=trending
```

## ERC-8004 Registration
1. Deploy or expose `/.well-known/agent-card.json` at a public HTTPS URL.
2. Register the agent on Celo Mainnet's **ERC-8004 Identity Registry** and record the minted Agent ID in `.env` (`ERC8004_AGENT_ID`).

## Verified Celo Mainnet Proof-of-Work
- **ERC-8004 Identity Registry**: `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`
- **Registered Agent ID**: `#10278` ([TX `0x2001c59e...`](https://celoscan.io/tx/0x2001c59e6d5026721fdbaf86f2a00ce7950c6116fccf2e1e238162504decfeca))
- **Agent Card URI**: https://arcanumfleet.com/assets/celo-agent-card.json
- **Live x402 `0.01 USDC` Mainnet Settlement TX (Attribution-Tagged `celo_f15a73f8eb27`)**: [`0x02319d4c...`](https://celoscan.io/tx/0x02319d4ca3b1c07081520a15d8ec94d193aa3c433d82803dbc96e0abf0973892)
- **Demo Video (<= 3 min)**: https://youtu.be/GjeuTod27mQ

## License
## Altana Smart Agentic Wallets Track

In [`altana/run_altana_flow.mjs`](altana/run_altana_flow.mjs), we integrate `@altananetwork/sdk` (`createClient({ chains: [CELO], appCode: "celo_f15a73f8eb27" })`) with `viem` on **Celo Mainnet (Chain ID 42220)** to demonstrate bounded, revocable autonomous x402 payments:

- **Altana Smart Wallet (EIP-7702):** `0xa814d076B5Be618B783A39C9791D3b7be75Ac960`
- **Session Key Policy:**
  - **Spend Cap:** `0.05 USDC / day` (`50_000n` micro-USDC)
  - **Call Allowlist:** `0xcebA9300f2b948710d2653dD7B07f33A8B32118C` (`USDC`) `transfer(address,uint256)` only
  - **Expiry:** `24 hours`
- **Verified Celo Mainnet Transactions (`celo.blockscout.com`):**
  - **Fund Altana Wallet (25 CELO, ERC-8021 tagged):** [`0x49ab3260ec57b75968f9628f0ddd41262f8b4a4ee59808793ace733619aee11a`](https://celo.blockscout.com/tx/0x49ab3260ec57b75968f9628f0ddd41262f8b4a4ee59808793ace733619aee11a)
  - **Fund Altana Wallet (USDC, ERC-8021 tagged):** [`0x6029e54c945ee1482e691fae2384f44bf9a5e15c5744f886bd04067f1255857e`](https://celo.blockscout.com/tx/0x6029e54c945ee1482e691fae2384f44bf9a5e15c5744f886bd04067f1255857e)
  - **Grant Scoped Session Key:** [`0x0186ae04ca3ed9b01768bc73a0a9fffd5285e8693aacbb6cab93291bfa9513fe`](https://celo.blockscout.com/tx/0x0186ae04ca3ed9b01768bc73a0a9fffd5285e8693aacbb6cab93291bfa9513fe) (`status=ok`, block `84649944`)
  - **Execute 0.01 USDC x402 Payment to Agent Wallet (`0xcE0d...0162`) via Session Key:** [`0x70586452c9cdc3d50069957a285abbab4756f5246f78b14f3d835a9fc4105923`](https://celo.blockscout.com/tx/0x70586452c9cdc3d50069957a285abbab4756f5246f78b14f3d835a9fc4105923) (`status=ok`, block `84649962`)
  - **Revoke Session Key On-Chain:** [`0x163f4f6bc37691a00bef958dbc6e4ff7923878a37d28e0aed79b6573abc77cb4`](https://celo.blockscout.com/tx/0x163f4f6bc37691a00bef958dbc6e4ff7923878a37d28e0aed79b6573abc77cb4) (`status=ok`, block `84649966`)

## Textile FX Stablecoin Corridors Track

In [`textile/run_textile_fx.mjs`](textile/run_textile_fx.mjs), our Celo Agent wallet (`0xcE0dA0948d8fA0B7f91114556402Ea4Fd8750162`) autonomously executes a 2-hop non-custodial FX corridor on **Celo Mainnet (`42220`)** via the **Textile FX v2 RFQ API** (`https://api.textilecredit.com/v2/rfq/request`) using EIP-712 `TakerControl` proof-of-control signing and Textile's on-chain `LimitOrderReactor` (`0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3`). Every approval and settlement transaction carries our ERC-8021 attribution suffix (`celo_f15a73f8eb27`).

- **Verified Celo Mainnet Transactions (`celo.blockscout.com` — all `status=ok`, `has_8021=true`):**
  - **Hop 1 (`2.5 CELO → 0.114070 USDT`, RFQ `rfq_C9PxRwIDW7O7cfqb`):**
    - Approval: [`0xff7853054809251b1b629404033fe46b332b88965a9648aee63c0231c700b0e5`](https://celo.blockscout.com/tx/0xff7853054809251b1b629404033fe46b332b88965a9648aee63c0231c700b0e5) (`block 84653195`)
    - Swap: [`0xc592566a66f952159459f0aacde33456803de5e5ba46ab52b4aef52ad89822e9`](https://celo.blockscout.com/tx/0xc592566a66f952159459f0aacde33456803de5e5ba46ab52b4aef52ad89822e9) (`block 84653196`)
  - **Hop 2 (`0.11 USDT → 2.4074 CELO`, RFQ `rfq_cvnuNdRH4RR7lm-m`):**
    - Approval: [`0x782a84e1e0a42bac585c5f895cd56fc2ccd3ffffccc52a1c77fc91f7cadafa33`](https://celo.blockscout.com/tx/0x782a84e1e0a42bac585c5f895cd56fc2ccd3ffffccc52a1c77fc91f7cadafa33) (`block 84653199`)
    - Swap: [`0x9d96cc3d90cc44eed83e5176cb1c20e831d8e6854abff5aa77d1b727dffbb33c`](https://celo.blockscout.com/tx/0x9d96cc3d90cc44eed83e5176cb1c20e831d8e6854abff5aa77d1b727dffbb33c) (`block 84653201`)

MIT — see [LICENSE](LICENSE).
