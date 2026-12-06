"""
Arcanum Celo x402 Radar Agent — Standalone Pay-Per-Call Market Intelligence Agent on Celo Mainnet.
Built for Celo "Agents Open for Business" Hackathon (Dec 2026).
- HTTP 402 (x402 v2) payment challenge & on-chain Celo ERC-20 Transfer receipt verification
- ERC-8004 Agent Identity metadata at /.well-known/agent-card.json
- Live Solana Long-Tail DEX pool risk scans powered by CoinGecko / GeckoTerminal API
"""

import base64
import json
import os
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Set

import httpx
import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI, Header, Request
from fastapi.responses import HTMLResponse, JSONResponse

load_dotenv(Path(__file__).resolve().parent / ".env")

CELO_NETWORK = os.getenv("CELO_NETWORK", "eip155:42220")
CELO_RPC_URL = os.getenv("CELO_RPC_URL", "https://forno.celo.org")
CELO_TOKEN_ADDRESS = os.getenv("CELO_TOKEN_ADDRESS", "0xcebA9300f2b948710d2653dD7B07f33A8B32118C").lower()
CELO_TOKEN_SYMBOL = os.getenv("CELO_TOKEN_SYMBOL", "USDC")
CELO_TOKEN_DECIMALS = int(os.getenv("CELO_TOKEN_DECIMALS", "6"))
X402_PRICE_AMOUNT = int(os.getenv("X402_PRICE_AMOUNT", "10000"))
PAY_TO_ADDRESS = os.getenv("PAY_TO_ADDRESS", "0xcE0dA0948d8fA0B7f91114556402Ea4Fd8750162").lower()
ERC8004_AGENT_ID = os.getenv("ERC8004_AGENT_ID", "")
COINGECKO_KEY = os.getenv("COINGECKO_ANALYSTPLAN_KEY", "").strip()
CORRIDOR_OWNER_KEY = os.getenv("CORRIDOR_OWNER_KEY", "").strip()

# ERC-20 Transfer(address,address,uint256) topic0
TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
RECEIPTS_FILE = Path(__file__).resolve().parent / "receipts.json"


def _load_used_tx_hashes() -> Set[str]:
    if RECEIPTS_FILE.exists():
        try:
            data = json.loads(RECEIPTS_FILE.read_text(encoding="utf-8"))
            if isinstance(data, list):
                return {str(x).lower() for x in data}
        except Exception:
            pass
    return set()


def _save_used_tx_hashes(hashes: Set[str]) -> None:
    tmp = RECEIPTS_FILE.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(sorted(hashes), indent=2) + "\n", encoding="utf-8")
    tmp.replace(RECEIPTS_FILE)


USED_TX_HASHES: Set[str] = _load_used_tx_hashes()

app = FastAPI(title="Arcanum Celo x402 Radar Agent", version="1.0.0")


def _utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _x402_challenge(resource: str) -> JSONResponse:
    human_price = X402_PRICE_AMOUNT / (10 ** CELO_TOKEN_DECIMALS)
    return JSONResponse(
        status_code=402,
        content={
            "x402Version": 2,
            "resource": resource,
            "description": f"Pay {human_price} {CELO_TOKEN_SYMBOL} on Celo ({CELO_NETWORK}) to unlock a live Long-Tail Radar scan, then retry with header X-PAYMENT-TX: <tx_hash>.",
            "accepts": [
                {
                    "scheme": "exact",
                    "network": CELO_NETWORK,
                    "asset": CELO_TOKEN_ADDRESS,
                    "payTo": PAY_TO_ADDRESS,
                    "amount": str(X402_PRICE_AMOUNT),
                    "resource": resource,
                    "maxTimeoutSeconds": 300,
                    "extra": {"symbol": CELO_TOKEN_SYMBOL, "decimals": CELO_TOKEN_DECIMALS, "name": "USDC", "version": "2"},
                }
            ],
        },
    )


async def _verify_celo_payment(tx_hash: str) -> Dict[str, Any]:
    tx_hash = tx_hash.strip().lower()
    if not tx_hash.startswith("0x") or len(tx_hash) != 66:
        return {"ok": False, "error": "Invalid Celo transaction hash format."}
    if tx_hash in USED_TX_HASHES:
        return {"ok": False, "error": "Transaction hash already redeemed (replay protection)."}
    if PAY_TO_ADDRESS == "0x0000000000000000000000000000000000000000":
        return {"ok": False, "error": "PAY_TO_ADDRESS is not configured in .env."}

    async with httpx.AsyncClient(timeout=12.0) as client:
        r = await client.post(
            CELO_RPC_URL,
            json={"jsonrpc": "2.0", "id": 1, "method": "eth_getTransactionReceipt", "params": [tx_hash]},
        )
        receipt = r.json().get("result")
    if not receipt:
        return {"ok": False, "error": "Transaction receipt not found on Celo RPC yet."}
    if receipt.get("status") != "0x1":
        return {"ok": False, "error": "Celo transaction reverted."}

    expected_to_topic = "0x" + PAY_TO_ADDRESS.replace("0x", "").rjust(64, "0")
    for log in receipt.get("logs", []):
        if str(log.get("address", "")).lower() != CELO_TOKEN_ADDRESS:
            continue
        topics = [t.lower() for t in (log.get("topics") or [])]
        if len(topics) >= 3 and topics[0] == TRANSFER_TOPIC and topics[2] == expected_to_topic:
            amount = int(log.get("data", "0x0"), 16)
            if amount >= X402_PRICE_AMOUNT:
                USED_TX_HASHES.add(tx_hash)
                _save_used_tx_hashes(USED_TX_HASHES)
                return {"ok": True, "tx_hash": tx_hash, "amount": amount, "block": receipt.get("blockNumber")}

    return {"ok": False, "error": f"No qualifying {CELO_TOKEN_SYMBOL} Transfer >= {X402_PRICE_AMOUNT} to {PAY_TO_ADDRESS} found in receipt."}


async def _fetch_longtail_scan(mode: str) -> Dict[str, Any]:
    mode = "new" if mode == "new" else "trending"
    endpoint = f"networks/solana/{'new_pools' if mode == 'new' else 'trending_pools'}"
    raw_pools: List[Dict[str, Any]] = []
    source = "geckoterminal-public"
    async with httpx.AsyncClient(timeout=12.0) as client:
        if COINGECKO_KEY and not COINGECKO_KEY.startswith("your_"):
            r = await client.get(
                f"https://pro-api.coingecko.com/api/v3/onchain/{endpoint}",
                headers={"x-cg-pro-api-key": COINGECKO_KEY, "Accept": "application/json"},
            )
            if r.status_code == 200:
                raw_pools = r.json().get("data", [])
                source = "coingecko-analyst-pro"
        if not raw_pools:
            r = await client.get(f"https://api.geckoterminal.com/api/v2/{endpoint}", headers={"Accept": "application/json"})
            if r.status_code == 200:
                raw_pools = r.json().get("data", [])

    results = []
    for p in raw_pools[:10]:
        a = p.get("attributes") or {}
        liq = float(a.get("reserve_in_usd") or 0)
        vol24 = float((a.get("volume_usd") or {}).get("h24") or 0)
        results.append({
            "name": a.get("name") or "UNKNOWN",
            "pool_address": a.get("address") or "",
            "liquidity_usd": round(liq, 2),
            "volume_24h_usd": round(vol24, 2),
            "change_24h_pct": float((a.get("price_change_percentage") or {}).get("h24") or 0),
        })
    return {"ok": True, "mode": mode, "data_source": source, "scanned_at": _utc_now(), "pools": results}


@app.get("/.well-known/agent-card.json")
@app.get("/agent.json")
async def agent_card(request: Request):
    """ERC-8004 compatible Agent Identity & capabilities manifest."""
    base = str(request.base_url).rstrip("/")
    return {
        "schema": "erc-8004/v1",
        "name": "Arcanum Celo x402 Radar Agent",
        "description": "Autonomous pay-per-call DEX pool risk & momentum intelligence agent settled in Celo stablecoins via HTTP 402 (x402 v2).",
        "network": CELO_NETWORK,
        "erc8004_agent_id": ERC8004_AGENT_ID or "pending-mainnet-registration",
        "payment": {
            "protocol": "x402-v2",
            "asset": CELO_TOKEN_ADDRESS,
            "symbol": CELO_TOKEN_SYMBOL,
            "amount": str(X402_PRICE_AMOUNT),
            "payTo": PAY_TO_ADDRESS,
        },
        "endpoints": {
            "scan": f"{base}/api/scan?mode=trending",
            "health": f"{base}/health",
        },
    }


@app.get("/health")
async def health():
    return {"ok": True, "network": CELO_NETWORK, "token": CELO_TOKEN_SYMBOL, "ts": _utc_now()}


def _verify_x402_header(x_payment: str) -> Dict[str, Any]:
    try:
        decoded = json.loads(base64.b64decode(x_payment.strip()).decode("utf-8"))
        payload = decoded.get("payload") or {}
        auth = payload.get("authorization") or {}
        sig = payload.get("signature") or ""
        to_addr = str(auth.get("to") or "").lower()
        val = int(auth.get("value") or 0)
        if not sig or to_addr != PAY_TO_ADDRESS or val < X402_PRICE_AMOUNT:
            return {"ok": False, "error": "Invalid x402 X-PAYMENT authorization payload."}
        return {
            "ok": True,
            "scheme": decoded.get("scheme", "exact"),
            "network": decoded.get("network", CELO_NETWORK),
            "from": auth.get("from"),
            "to": to_addr,
            "amount": val,
        }
    except Exception as e:
        return {"ok": False, "error": f"Malformed X-PAYMENT header: {e}"}


@app.get("/api/scan")
async def api_scan(
    mode: str = "trending",
    x_payment_tx: str = Header(default="", alias="X-PAYMENT-TX"),
    x_payment: str = Header(default="", alias="X-PAYMENT"),
):
    """x402-gated Long-Tail Radar scan paid in Celo USDC/cUSD (supports X-PAYMENT and X-PAYMENT-TX)."""
    if not x_payment_tx and not x_payment:
        return _x402_challenge(f"/api/scan?mode={mode}")
    ver = _verify_x402_header(x_payment) if x_payment else await _verify_celo_payment(x_payment_tx)
    if not ver["ok"]:
        return JSONResponse(status_code=402, content={"ok": False, "error": ver["error"], "network": CELO_NETWORK})
    scan = await _fetch_longtail_scan(mode)
    scan["payment_receipt"] = ver
    return scan


@app.post("/api/corridor")
async def api_corridor(request: Request, x_owner_key: str = Header(default="", alias="X-OWNER-KEY")):
    """Owner-authenticated Textile FX corridor payout (USD stablecoin -> local stablecoin -> recipient)."""
    if not CORRIDOR_OWNER_KEY or x_owner_key != CORRIDOR_OWNER_KEY:
        return JSONResponse(status_code=401, content={"ok": False, "error": "Unauthorized: invalid X-OWNER-KEY."})
    body = await request.json()
    amount = str(body.get("amount", "1.00"))
    currency = str(body.get("currency", "cNGN"))
    recipient = str(body.get("recipient", "")).strip()
    if currency not in {"cNGN", "wBRL", "wARS", "IDRX"}:
        return JSONResponse(status_code=400, content={"ok": False, "error": "Unsupported local currency."})
    if not recipient.startswith("0x") or len(recipient) != 42:
        return JSONResponse(status_code=400, content={"ok": False, "error": "Valid 0x recipient address required."})
    cmd = ["node", str(Path(__file__).resolve().parent / "textile" / "run_textile_fx.mjs"), "--amount", amount, "--currency", currency, "--recipient", recipient]
    if body.get("payout_only"):
        cmd.append("--payout-only")
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if proc.returncode != 0:
        return JSONResponse(status_code=500, content={"ok": False, "error": proc.stderr.strip() or proc.stdout.strip()})
    summary = {}
    for line in proc.stdout.splitlines():
        if line.startswith("SUMMARY_JSON:"):
            summary = json.loads(line.split("SUMMARY_JSON:", 1)[1].strip())
    return {"ok": True, "corridor": summary}


@app.get("/", response_class=HTMLResponse)
async def home():
    human_price = X402_PRICE_AMOUNT / (10 ** CELO_TOKEN_DECIMALS)
    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Arcanum Celo x402 Radar Agent</title>
<style>body{{margin:0;background:#070b14;color:#e2e8f0;font-family:-apple-system,Segoe UI,sans-serif;padding:32px 20px;line-height:1.6}}
.wrap{{max-width:780px;margin:0 auto}}.card{{background:#0f172a;border:1px solid #1e293b;border-radius:14px;padding:18px;margin-bottom:16px}}
a{{color:#38bdf8}}code{{background:#020617;padding:2px 6px;border-radius:6px;color:#34d399}}</style></head>
<body><div class="wrap">
<h1>⚡ Arcanum Celo x402 Radar Agent</h1>
<p>Pay-per-call DEX pool risk &amp; momentum intelligence settled on <b>Celo ({CELO_NETWORK})</b> in <b>{human_price} {CELO_TOKEN_SYMBOL}</b> via HTTP 402 (<code>x402 v2</code>) with ERC-8004 agent identity.</p>
<div class="card"><b>Endpoints</b><ul>
<li><code>GET /.well-known/agent-card.json</code> — <a href="/.well-known/agent-card.json">ERC-8004 Agent Identity Manifest</a></li>
<li><code>GET /api/scan?mode=trending</code> — <a href="/api/scan?mode=trending">Trigger x402 Payment Challenge (HTTP 402)</a></li>
<li><code>GET /health</code> — <a href="/health">Health Check</a></li>
</ul></div>
<div class="card"><b>How to Pay &amp; Call</b><br>
1. Call <code>GET /api/scan?mode=trending</code> to receive the HTTP <code>402</code> Celo {CELO_TOKEN_SYMBOL} challenge.<br>
2. Send <code>{human_price} {CELO_TOKEN_SYMBOL}</code> on Celo to <code>{PAY_TO_ADDRESS}</code>.<br>
3. Retry with header <code>X-PAYMENT-TX: 0x&lt;celo_tx_hash&gt;</code> to receive live verified pool scan JSON.</div>
</div></body></html>"""


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8010")))
