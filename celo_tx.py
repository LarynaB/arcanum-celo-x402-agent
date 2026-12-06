"""
Single-point Celo Mainnet transaction builder with mandatory ERC-8021 Schema 0 attribution tagging.
Per https://github.com/celo-org/attribution-tags/blob/main/BUILDERS.md:
  [...calldata...] [code:N] [length:1] [schema:0x00] [marker: 0x8021 x 8]
Every transaction sent through this module carries the attribution suffix so nothing goes out untagged.
Never logs or prints private keys or .env values.
"""

import os
import time
from typing import Any, Dict, Tuple

import httpx
from eth_account import Account

DEFAULT_RPC_URL = "https://forno.celo.org"
DEFAULT_ATTRIBUTION_TAG = "celo_f15a73f8eb27"
ERC8021_MARKER = "8021" * 8  # 16 bytes (32 hex chars)


def erc8021_suffix(code: str = "") -> str:
    """Return hex string (without 0x) for ERC-8021 Schema 0 attribution suffix."""
    tag = (code or os.getenv("CELO_ATTRIBUTION_TAG") or DEFAULT_ATTRIBUTION_TAG).strip()
    if not tag:
        raise ValueError("Attribution tag must not be empty")
    tb = tag.encode("ascii")
    if len(tb) > 255:
        raise ValueError("Attribution tag exceeds 255 bytes")
    return tb.hex() + f"{len(tb):02x}" + "00" + ERC8021_MARKER


def append_erc8021(data_hex: str = "0x", code: str = "") -> str:
    """Idempotently append the ERC-8021 Schema 0 suffix to calldata."""
    clean = (data_hex or "0x").strip()
    if clean.startswith("0x") or clean.startswith("0X"):
        clean = clean[2:]
    if clean.lower().endswith(ERC8021_MARKER):
        return "0x" + clean
    return "0x" + clean + erc8021_suffix(code)


def send_tagged_tx(
    private_key: str,
    to: str,
    value_wei: int = 0,
    data: str = "0x",
    code: str = "",
    rpc_url: str = "",
    chain_id: int = 42220,
) -> Tuple[str, Dict[str, Any]]:
    """
    Build, ERC-8021 tag, sign, broadcast, and await receipt for a Celo Mainnet transaction.
    Returns (tx_hash, receipt_dict). Never logs or prints private_key.
    """
    rpc = (rpc_url or os.getenv("CELO_RPC_URL") or DEFAULT_RPC_URL).strip()
    acct = Account.from_key(private_key)
    tagged_data = append_erc8021(data, code=code)

    with httpx.Client(timeout=20.0) as client:
        nonce = int(
            client.post(
                rpc,
                json={"jsonrpc": "2.0", "id": 1, "method": "eth_getTransactionCount", "params": [acct.address, "pending"]},
            ).json()["result"],
            16,
        )
        gas_price = int(
            client.post(rpc, json={"jsonrpc": "2.0", "id": 2, "method": "eth_gasPrice", "params": []}).json()["result"],
            16,
        )
        est_resp = client.post(
            rpc,
            json={
                "jsonrpc": "2.0",
                "id": 3,
                "method": "eth_estimateGas",
                "params": [{"from": acct.address, "to": to, "value": hex(value_wei), "data": tagged_data}],
            },
        ).json()
        if "error" in est_resp:
            raise RuntimeError(f"eth_estimateGas error: {est_resp['error']}")
        gas_limit = int(int(est_resp["result"], 16) * 1.25)

        tx = {
            "chainId": chain_id,
            "nonce": nonce,
            "to": to,
            "value": value_wei,
            "gas": gas_limit,
            "gasPrice": int(gas_price * 1.15),
            "data": tagged_data,
        }
        signed = acct.sign_transaction(tx)
        raw = signed.raw_transaction.hex()
        if not raw.startswith("0x"):
            raw = "0x" + raw

        send_resp = client.post(
            rpc, json={"jsonrpc": "2.0", "id": 4, "method": "eth_sendRawTransaction", "params": [raw]}
        ).json()
        if "error" in send_resp:
            raise RuntimeError(f"eth_sendRawTransaction error: {send_resp['error']}")
        tx_hash = send_resp["result"]

        for _ in range(30):
            time.sleep(2)
            rr = client.post(
                rpc, json={"jsonrpc": "2.0", "id": 5, "method": "eth_getTransactionReceipt", "params": [tx_hash]}
            ).json()
            if rr.get("result"):
                return tx_hash, rr["result"]

    raise RuntimeError(f"Timed out waiting for receipt for {tx_hash}")
