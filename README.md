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
MIT — see [LICENSE](LICENSE).
