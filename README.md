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

## Textile FX corridor: agent revenue to local currency

In [`textile/run_textile_fx.mjs`](textile/run_textile_fx.mjs) and `POST /api/corridor` ([`server.py`](server.py)), our Celo Agent wallet (`0xcE0dA0948d8fA0B7f91114556402Ea4Fd8750162`) converts USD stablecoin revenue into a local-currency stablecoin (`cNGN`, `wBRL`, `wARS`, or `IDRX`) on **Celo Mainnet (`42220`)** via the **Textile FX v2 RFQ API** (`https://api.textilecredit.com/v2/rfq/request` + EIP-712 `TakerControl` signing), settling non-custodially through Textile's `LimitOrderReactor` (`0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3`), and pays out the local stablecoin to a user-specified recipient address. Every approval, swap, and payout tx carries our ERC-8021 attribution suffix (`celo_f15a73f8eb27`).

### Reproduce the Textile FX Corridor
```bash
# 1. Configure env vars in .env (see .env.example — never commit .env)
#    CELO_AGENT_PRIVATE_KEY=0x...
#    CORRIDOR_OWNER_KEY=<your-owner-api-secret>

# 2. Install Textile worker dependencies
cd textile && npm install

# 3. Run via CLI (Hop 2 uses Hop 1's actual output with an on-chain balance check)
node run_textile_fx.mjs --amount 1.00 --currency cNGN --recipient 0x78b9C6B91EB7E5898dc2C0d0896ab374ED0F23F5

# Or trigger via owner-authenticated API:
curl -X POST http://127.0.0.1:8010/api/corridor \
  -H "X-OWNER-KEY: $CORRIDOR_OWNER_KEY" -H "Content-Type: application/json" \
  -d '{"amount":"1.00","currency":"cNGN","recipient":"0x78b9C6B91EB7E5898dc2C0d0896ab374ED0F23F5"}'
```

### Captured Textile FX v2 RFQ Response (showing `LimitOrderReactor`)
```json
{
  "rfqId": "rfq_4A56JkJ--rhA4QRm",
  "status": "quoted",
  "quote": { "sellAmount": "1000000", "buyAmount": "1457784368" },
  "transactions": {
    "approval": { "to": "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", "chainId": 42220 },
    "swap": { "to": "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3", "chainId": 42220 }
  }
}
```

### Verified Celo Mainnet Corridor & Payout (`celo.blockscout.com` — all `status=ok`, `has_8021=true`)
- **Named Recipient:** `0x78b9C6B91EB7E5898dc2C0d0896ab374ED0F23F5` (Raalyn's user wallet — the same wallet that pays for x402 scans in the demo, distinct from Agent wallet `0xcE0d...0162`)
- **Funding Swap (`24 CELO → 1.103107 USDT`, RFQ `rfq_HgnDYvNbRCGJDDbE`):**
  - Approval: [`0xab10f2cda3b5decd16d7cb65ed10b6663d1cc73b6a24e0837f478ddbc69f603d`](https://celo.blockscout.com/tx/0xab10f2cda3b5decd16d7cb65ed10b6663d1cc73b6a24e0837f478ddbc69f603d) (`block 84653870`)
  - Swap: [`0x8a537ca7e3017b655b6dca1a0c41c289bc23c2876c9ea0de4c17858034b7811b`](https://celo.blockscout.com/tx/0x8a537ca7e3017b655b6dca1a0c41c289bc23c2876c9ea0de4c17858034b7811b) (`block 84653872`)
- **USD → Local Stablecoin Corridor (`1.00 USDT → 1,457.784368 cNGN`, RFQ `rfq_4A56JkJ--rhA4QRm`):**
  - Approval: [`0x179ff9e7fb6b6cdc7acf3eb70d029b30eb88399db85e9d607da252c05f169378`](https://celo.blockscout.com/tx/0x179ff9e7fb6b6cdc7acf3eb70d029b30eb88399db85e9d607da252c05f169378) (`block 84653874`)
  - Swap: [`0xbec3a9e205bd9109d9d0e0b3b8907c2114c3494a3c25108c2de6a43b1c497b8c`](https://celo.blockscout.com/tx/0xbec3a9e205bd9109d9d0e0b3b8907c2114c3494a3c25108c2de6a43b1c497b8c) (`block 84653876`)
- **Local Currency Payout (`1,000.00 cNGN` → Raalyn `0x78b9...23F5`):**
  - Transfer: [`0xf3e00564a45f4bba9dc8cfe757fc0768106063d3cba4cee23e0d44d35ad796c6`](https://celo.blockscout.com/tx/0xf3e00564a45f4bba9dc8cfe757fc0768106063d3cba4cee23e0d44d35ad796c6) (`block 84655476`)

## Agent Vault: Online & Onchain Checkout Track

In [`agentvault/run_agentvault_flow.mjs`](agentvault/run_agentvault_flow.mjs), we integrate **`@agentvault/playwright`** (`wss://proxy.agentvault.io/v1` + `https://api.agentvault.io`) so our agent can:
1. **Online TEE-Proxied Login (zero raw credentials):** Fetches mock tokens via `listTokens()` for saved login `herokuapp`, launches the Agent Vault TEE-proxied browser (`session a0e33c94-13f7-4a58-9f2d-2a2c3692ea40`), and signs into `https://the-internet.herokuapp.com/login` where the TEE proxy substitutes the real username/password at fill time (our agent never sees the password; `page.evaluate` is blocked by the TEE).
2. **Onchain Celo Mainnet x402 Payment:** Calls our live public edge endpoint [`https://arcanumfleet.com/celo/scan?mode=trending`](https://arcanumfleet.com/celo/scan?mode=trending) (`HTTP 402` → pays `0.01 USDC` on Celo Mainnet tagged with ERC-8021 `celo_f15a73f8eb27` → `HTTP 200` with 10 live pools).

- **Verified Celo Mainnet x402 TX (`celo.blockscout.com`):**
  - [`0x1323dadb81466eb2c9a517ef82a092e9763f128c3324b1a998e209dad52d20dd`](https://celo.blockscout.com/tx/0x1323dadb81466eb2c9a517ef82a092e9763f128c3324b1a998e209dad52d20dd) (`status=ok`, `has_8021=true`, `block 84657608`)

```bash
cd agentvault && npm install && node run_agentvault_flow.mjs
```

MIT — see [LICENSE](LICENSE).
