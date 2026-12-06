/**
 * Arcanum Celo x402 Radar Agent — Altana Smart Agentic Wallet Flow (Celo Mainnet 42220)
 * Reuses the persistent Altana smart wallet (0xa814d076B5Be618B783A39C9791D3b7be75Ac960) whose
 * owner/admin key is held by Raalyn in secrets/.env (gitignored; never printed).
 *
 * Flow:
 *   1) Load existing Altana smart wallet (never generates a new wallet per run)
 *   2) Grant a scoped session key: 0.05 USDC/day cap, USDC transfer() allowlist, 24h expiry
 *   3) Inside try/finally (guaranteeing revokeSession always runs):
 *        a) Call our live /api/scan via Altana's fetchWithX402 (HTTP 402 -> session-key x402 auth -> HTTP 200)
 *        b) Settle 0.01 USDC on-chain to Agent wallet 0xcE0d...0162 via client.execute under the session key
 *   4) Finally: revokeSession on-chain and verify grant/pay/revoke on celo.blockscout.com
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createClient,
  CELO,
  signerFromPrivateKey,
  fetchWithX402,
} from "@altananetwork/sdk";
import {
  createPublicClient,
  encodeFunctionData,
  http,
  parseAbi,
} from "viem";
import { generatePrivateKey } from "viem/accounts";
import { celo } from "viem/chains";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const USDC = "0xcebA9300f2b948710d2653dD7B07f33A8B32118C";
const AGENT_WALLET = "0xcE0dA0948d8fA0B7f91114556402Ea4Fd8750162";
const TAG = "celo_f15a73f8eb27";
const SCAN_URL = process.env.SCAN_URL || "http://127.0.0.1:8010/api/scan?mode=trending";

const ERC20_ABI = parseAbi([
  "function transfer(address to, uint256 amount) returns (bool)",
  "function balanceOf(address account) view returns (uint256)",
]);

function normalizePk(pk) {
  return pk.startsWith("0x") ? pk : `0x${pk}`;
}

function loadEnvVar(name) {
  if (process.env[name]) return process.env[name].trim();
  const envPath = path.resolve(__dirname, "../../../secrets/.env");
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
      if (line.trim().startsWith(`${name}=`)) {
        return line.split("=", 2)[1].trim();
      }
    }
  }
  return "";
}

function loadAltanaOwnerKey() {
  const fromEnv = loadEnvVar("CELO_ALTANA_OWNER_KEY");
  if (fromEnv) return normalizePk(fromEnv);
  throw new Error("CELO_ALTANA_OWNER_KEY not found in secrets/.env (refusing to generate a new wallet)");
}

async function checkBlockscout(label, txHash) {
  if (!txHash) {
    console.log(`  [Blockscout] ${label}: (no tx hash)`);
    return;
  }
  for (let i = 0; i < 8; i++) {
    try {
      const r = await fetch(`https://celo.blockscout.com/api/v2/transactions/${txHash}`);
      if (r.ok) {
        const d = await r.json();
        console.log(`  [Blockscout] ${label}: status=${d.status} block=${d.block_number} url=https://celo.blockscout.com/tx/${txHash}`);
        return;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 2500));
  }
  console.log(`  [Blockscout] ${label}: pending indexing (url=https://celo.blockscout.com/tx/${txHash})`);
}

async function main() {
  const ownerPk = loadAltanaOwnerKey();
  const client = createClient({ chains: [CELO], appCode: TAG });
  const ownerSigner = signerFromPrivateKey(ownerPk);
  const sessionSigner = signerFromPrivateKey(generatePrivateKey());

  console.log("1) Loading persistent Altana Smart Wallet on Celo Mainnet (appCode:", TAG, ")...");
  const wallet = await client.createWallet({ signer: ownerSigner });
  console.log("   ALTANA_WALLET_ADDRESS:", wallet.address);

  // 2) Grant scoped session key: 0.05 USDC/day, allowlisted only to USDC transfer(), 24h expiry
  const expiry = Math.floor(Date.now() / 1000) + 24 * 60 * 60;
  console.log("2) Granting Altana Session Key (cap=0.05 USDC/day, allowlist=USDC transfer(), expiry=24h)...");
  const grantRes = await client.grantSession({
    wallet,
    signer: ownerSigner,
    sessionSigner,
    permissions: {
      calls: [{ to: USDC, signature: "transfer(address,uint256)" }],
      spend: [{ token: USDC, limit: 50_000n, period: "day" }],
    },
    expiry,
  });
  const session = grantRes.session || grantRes;
  const grantTx = grantRes.transactionHash || grantRes.txHash || grantRes.hash || "";
  console.log("   GRANT_SESSION_TX:", grantTx);

  let payTx = "";
  let revokeTx = "";
  let x402Status = 0;
  let x402Pools = 0;

  try {
    // 3a) Pay through x402 using Altana's fetchWithX402 under the session key
    console.log("3a) Calling live /api/scan via Altana fetchWithX402 (402 -> sign -> 200)...");
    const resp = await fetchWithX402(
      session,
      SCAN_URL,
      { method: "GET" },
      { chainId: 42220, preferRail: "eip3009", checkApprovals: false, checkSpendCap: true }
    );
    x402Status = resp.status;
    const scanBody = await resp.json().catch(() => ({}));
    x402Pools = Array.isArray(scanBody.pools) ? scanBody.pools.length : 0;
    console.log("   X402_SCAN_HTTP:", x402Status, "| pools:", x402Pools, "| payTo:", scanBody.payment_receipt?.to || AGENT_WALLET);

    // 3b) Settle 0.01 USDC on-chain to Agent wallet via session key
    console.log("3b) Settling 0.01 USDC on-chain to Agent wallet via Altana Session Key...");
    const payData = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: "transfer",
      args: [AGENT_WALLET, 10_000n],
    });
    const payRes = await client.execute({
      session,
      calls: [{ to: USDC, value: 0n, data: payData }],
    });
    payTx = payRes.transactionHash || payRes.txHash || payRes.hash || "";
    console.log("   PAY_X402_TX:", payTx);
  } finally {
    // 4) Always revoke session key on-chain even if an error occurred above
    console.log("4) Revoking Altana Session Key on-chain (try/finally guaranteed)...");
    const revokeRes = await client.revokeSession({
      wallet,
      signer: ownerSigner,
      session,
    });
    revokeTx = revokeRes.transactionHash || revokeRes.txHash || revokeRes.hash || "";
    console.log("   REVOKE_SESSION_TX:", revokeTx);
  }

  console.log("\n--- BLOCKSCOUT VERIFICATION ---");
  await checkBlockscout("GRANT_SESSION", grantTx);
  await checkBlockscout("PAY_0.01_USDC", payTx);
  await checkBlockscout("REVOKE_SESSION", revokeTx);

  console.log("\nSUMMARY_JSON:", JSON.stringify({
    altana_wallet: wallet.address,
    x402_http: x402Status,
    x402_pools: x402Pools,
    grant_tx: grantTx,
    pay_tx: payTx,
    revoke_tx: revokeTx,
  }));
}

main().catch((err) => {
  console.error("ALTANA_FLOW_ERR:", err?.shortMessage || err?.message || err);
  process.exit(1);
});
