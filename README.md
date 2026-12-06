# Arcanum Celo x402 Radar Agent

**Standalone Pay-Per-Call On-Chain Market Intelligence Agent on Celo Mainnet**  
Built for the **Celo "Agents Open for Business" Hackathon (Dec 2026)**.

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

MIT — see [LICENSE](LICENSE).
