#!/usr/bin/env bash
set -euo pipefail

# Arcanum Celo x402 Radar Agent — Live Interactive Demo Script
# Runs all 4 steps on Celo Mainnet (Chain ID 42220), pausing for Enter between steps.
# Set DEMO_AUTO=1 to run non-interactively for testing. Never prints private keys.

DIR="$(cd "$(dirname "$0")" && pwd)"
PY="${PY:-$DIR/../../venv/bin/python3}"
if [ ! -x "$PY" ]; then
  PY="python3"
fi

pause_step() {
  if [ "${DEMO_AUTO:-0}" != "1" ]; then
    echo ""
    read -r -p ">>> Press ENTER to continue to the next step..." _
  fi
}

banner() {
  echo ""
  echo "================================================================================"
  echo "  $1"
  echo "================================================================================"
}

# Start local agent server in background if port 8010 is not already listening
SRV_PID=""
cleanup() {
  if [ -n "$SRV_PID" ]; then
    kill "$SRV_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

if ! curl -sS --max-time 2 http://127.0.0.1:8010/health >/dev/null 2>&1; then
  "$PY" "$DIR/server.py" >/tmp/celo_demo_server.log 2>&1 &
  SRV_PID=$!
  for _ in $(seq 1 20); do
    if curl -sS --max-time 1 http://127.0.0.1:8010/health >/dev/null 2>&1; then
      break
    fi
    sleep 0.4
  done
fi

banner "STEP 1 / 4 — VERIFY ERC-8004 AGENT IDENTITY #10278 ON CELO MAINNET"
"$PY" -c '
import httpx
from eth_abi import encode, decode
from eth_utils import keccak

RPC = "https://forno.celo.org"
REGISTRY = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"
AGENT_ID = 10278

data = "0x" + (keccak(text="tokenURI(uint256)")[:4] + encode(["uint256"], [AGENT_ID])).hex()
r = httpx.post(RPC, json={"jsonrpc":"2.0","id":1,"method":"eth_call","params":[{"to":REGISTRY,"data":data},"latest"]}, timeout=10.0).json()
uri = decode(["string"], bytes.fromhex(r["result"][2:]))[0]
print(f"  Registry : {REGISTRY} (Celo Mainnet 42220)")
print(f"  Agent ID : #{AGENT_ID}")
print(f"  tokenURI : {uri}")
card = httpx.get(uri, timeout=10.0).json()
name = card.get("name")
proto = card.get("payment", {}).get("protocol")
sym = card.get("payment", {}).get("symbol")
print(f"  Name     : {name}")
print(f"  Protocol : {proto} ({sym})")
'
pause_step

banner "STEP 2 / 4 — CALL GET /api/scan (UNPAID) -> HTTP 402 x402 CHALLENGE"
HTTP_CODE=$(curl -sS -o /tmp/celo_demo_402.json -w "%{http_code}" "http://127.0.0.1:8010/api/scan?mode=trending")
echo "  HTTP Status: $HTTP_CODE Payment Required"
"$PY" -m json.tool /tmp/celo_demo_402.json
pause_step

banner "STEP 3 / 4 — PAY 0.01 USDC ON CELO MAINNET FROM PAYER -> AGENT (ERC-8021 TAGGED)"
TX_HASH=$("$PY" -c '
import os, sys
from pathlib import Path
from eth_abi import encode
from eth_utils import keccak

sys.path.insert(0, "'"$DIR"'")
from celo_tx import send_tagged_tx

USDC = "0xcebA9300f2b948710d2653dD7B07f33A8B32118C"
AGENT_ADDR = "0xcE0dA0948d8fA0B7f91114556402Ea4Fd8750162"

pk = os.getenv("CELO_PAYER_PRIVATE_KEY", "").strip()
if not pk:
    env_p = Path("'"$DIR"'/../../secrets/.env")
    if env_p.is_file():
        for ln in env_p.read_text().splitlines():
            if ln.strip().startswith("CELO_PAYER_PRIVATE_KEY="):
                pk = ln.split("=", 1)[1].strip()
                break
if not pk:
    raise SystemExit("CELO_PAYER_PRIVATE_KEY not set")

tdata = "0x" + (keccak(text="transfer(address,uint256)")[:4] + encode(["address","uint256"], [AGENT_ADDR, 10000])).hex()
h, _ = send_tagged_tx(pk, to=USDC, data=tdata)
print(h)
')
echo "  Paid 0.01 USDC on Celo Mainnet!"
echo "  TX Hash  : $TX_HASH"
echo "  Celoscan : https://celoscan.io/tx/$TX_HASH"
pause_step

banner "STEP 4 / 4 — RETRY GET /api/scan WITH X-PAYMENT-TX -> HTTP 200 OK"
HTTP_PAID=$(curl -sS -o /tmp/celo_demo_200.json -w "%{http_code}" -H "X-PAYMENT-TX: $TX_HASH" "http://127.0.0.1:8010/api/scan?mode=trending")
echo "  HTTP Status: $HTTP_PAID OK"
"$PY" -c '
import json
d = json.load(open("/tmp/celo_demo_200.json"))
print("  Verified Receipt:", json.dumps(d.get("payment_receipt")))
print("  Data Source     :", d.get("data_source"), "| Pools returned:", len(d.get("pools", [])))
print("  Top 3 Pools:")
for p in d.get("pools", [])[:3]:
    name, liq, vol, chg = p.get("name"), p.get("liquidity_usd", 0), p.get("volume_24h_usd", 0), p.get("change_24h_pct", 0)
    print(f"    • {name:20s} | Liq ${liq:>10,.0f} | Vol24h ${vol:>10,.0f} | 24h {chg:+.2f}%")
'
echo ""
echo "================================================================================"
echo "  DEMO COMPLETE — Arcanum Celo x402 Radar Agent (ERC-8004 #10278)"
echo "================================================================================"
