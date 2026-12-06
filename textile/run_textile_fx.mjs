/**
 * Arcanum Celo x402 Radar Agent — Textile FX Stablecoin Corridors (Celo Mainnet 42220)
 * Autonomous 2-hop FX corridor via Textile FX v2 RFQ API (https://api.textilecredit.com/v2):
 *   Hop 1: CELO -> USDT (23 CELO -> ~1.05 USDT)
 *   Hop 2: USDT -> cNGN (1.00 USDT -> ~1,455 cNGN, Nigerian Naira stablecoin corridor)
 * Every on-chain transaction (approve + RFQ settlement) carries our ERC-8021 attribution suffix
 * for code `celo_f15a73f8eb27` and is verified on celo.blockscout.com.
 * Never prints private keys or .env values.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  http,
  parseAbi,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";
import { toDataSuffix } from "@celo/attribution-tags";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API_BASE = "https://api.textilecredit.com/v2";
const CHAIN_ID = 42220;
const TAG = "celo_f15a73f8eb27";

const TOKENS = {
  CELO: "0x471EcE3750Da237f93B8E339c536989b8978a438",
  USDT: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",
  cNGN: "0xf6829d7393dae24509eb1e52ee8e572e2e271a4f",
};

const ERC20_ABI = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
]);

function loadAgentKey() {
  if (process.env.CELO_AGENT_PRIVATE_KEY) return normalizePk(process.env.CELO_AGENT_PRIVATE_KEY.trim());
  const kpPath = path.resolve(__dirname, "../../../secrets/celo_burner_keypair.json");
  const kp = JSON.parse(fs.readFileSync(kpPath, "utf8"));
  return normalizePk(kp.private_key || kp.privateKey);
}

function normalizePk(pk) {
  return pk.startsWith("0x") ? pk : `0x${pk}`;
}

async function checkBlockscout(label, txHash) {
  if (!txHash) return;
  for (let i = 0; i < 8; i++) {
    try {
      const r = await fetch(`https://celo.blockscout.com/api/v2/transactions/${txHash}`);
      if (r.ok) {
        const d = await r.json();
        const raw = (d.raw_input || "").toLowerCase();
        const has8021 = raw.endsWith("8021".repeat(8));
        console.log(`  [Blockscout] ${label}: status=${d.status} block=${d.block_number} has_8021=${has8021} url=https://celo.blockscout.com/tx/${txHash}`);
        return { status: d.status, block: d.block_number, has_8021: has8021 };
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 2500));
  }
  console.log(`  [Blockscout] ${label}: pending indexing (url=https://celo.blockscout.com/tx/${txHash})`);
  return null;
}

async function signTakerProof(account) {
  const nonce = `0x${crypto.randomBytes(32).toString("hex")}`;
  const issuedAt = Date.now();
  const signature = await account.signTypedData({
    domain: { name: "Textile Taker Control", version: "1", chainId: CHAIN_ID },
    types: {
      TakerControl: [
        { name: "taker", type: "address" },
        { name: "chainId", type: "uint256" },
        { name: "nonce", type: "bytes32" },
        { name: "issuedAt", type: "uint256" },
      ],
    },
    primaryType: "TakerControl",
    message: {
      taker: account.address,
      chainId: BigInt(CHAIN_ID),
      nonce,
      issuedAt: BigInt(issuedAt),
    },
  });
  return { nonce, issuedAt, signature };
}

async function executeTextileHop({ label, sellToken, buyToken, sellAmount, account, pubClient, walletClient, dataSuffix }) {
  console.log(`\n=== ${label} ===`);
  const takerProof = await signTakerProof(account);
  const reqBody = {
    chainId: CHAIN_ID,
    sellToken,
    buyToken,
    sellAmount: sellAmount.toString(),
    taker: account.address,
    takerProof,
  };
  const r = await fetch(`${API_BASE}/rfq/request`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(reqBody),
  });
  const json = await r.json();
  if (!r.ok || !json?.data) {
    throw new Error(`RFQ request failed (${r.status}): ${JSON.stringify(json)}`);
  }
  const q = json.data;
  const rfqId = q.rfqId || q.id;
  const sellAmt = q.quote?.sellAmount || sellAmount.toString();
  const buyAmt = q.quote?.buyAmount || "";
  const txMap = q.transactions || {};
  const txs = [];
  if (txMap.approval) txs.push({ label: "approval", ...txMap.approval });
  if (txMap.swap) txs.push({ label: "swap", ...txMap.swap });
  console.log("  RFQ_ID:", rfqId, "status:", q.status, "sellAmount:", sellAmt, "buyAmount:", buyAmt, "tx_count:", txs.length);

  if (!txs.length) {
    throw new Error(`No approval/swap in RFQ response: ${JSON.stringify(q).slice(0, 300)}`);
  }

  const hashes = [];
  for (let i = 0; i < txs.length; i++) {
    const txObj = txs[i];
    const rawData = (txObj.data || "0x").startsWith("0x") ? (txObj.data || "0x") : `0x${txObj.data}`;
    const taggedData = `${rawData}${dataSuffix.slice(2)}`;
    const value = txObj.value ? BigInt(txObj.value) : 0n;
    console.log(`  Broadcasting tx ${i + 1}/${txs.length} (${txObj.label}) to ${txObj.to} (ERC-8021 tagged)...`);
    const hash = await walletClient.sendTransaction({
      to: txObj.to,
      value,
      data: taggedData,
    });
    const receipt = await pubClient.waitForTransactionReceipt({ hash });
    console.log(`  TX_${i + 1} (${txObj.label}):`, hash, "status:", receipt.status);
    hashes.push({ label: txObj.label, hash });
  }

  const swapHash = hashes[hashes.length - 1].hash;
  if (rfqId) {
    try {
      const sr = await fetch(`${API_BASE}/rfq/${rfqId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ txHash: swapHash, claimToken: q.claimToken }),
      });
      console.log("  Textile /submit:", sr.status);
    } catch {}
  }

  return { rfqId, sellAmount: sellAmt, buyAmount: buyAmt, hashes, swapHash };
}

async function main() {
  const pk = loadAgentKey();
  const account = privateKeyToAccount(pk);
  const dataSuffix = toDataSuffix(TAG);
  const pubClient = createPublicClient({ chain: celo, transport: http("https://forno.celo.org") });
  const walletClient = createWalletClient({ account, chain: celo, transport: http("https://forno.celo.org") });

  console.log("Agent Wallet:", account.address, "| ERC-8021 Tag:", TAG);

  // Hop 1: 24 CELO -> ~1.09 USDT
  const hop1 = await executeTextileHop({
    label: "Hop 1: CELO -> USDT (24 CELO)",
    sellToken: TOKENS.CELO,
    buyToken: TOKENS.USDT,
    sellAmount: 24_000_000_000_000_000_000n,
    account,
    pubClient,
    walletClient,
    dataSuffix,
  });

  // Hop 2: 1.00 USDT -> cNGN (USD stablecoin -> Nigerian Naira local stablecoin corridor)
  const hop2 = await executeTextileHop({
    label: "Hop 2: USDT -> cNGN (1.00 USDT -> Nigerian Naira stablecoin)",
    sellToken: TOKENS.USDT,
    buyToken: TOKENS.cNGN,
    sellAmount: 1_000_000n,
    account,
    pubClient,
    walletClient,
    dataSuffix,
  });

  console.log("\n--- BLOCKSCOUT VERIFICATION ---");
  for (const h of hop1.hashes) await checkBlockscout(`HOP1_${h.label}`, h.hash);
  for (const h of hop2.hashes) await checkBlockscout(`HOP2_${h.label}`, h.hash);

  const cngnBal = await pubClient.readContract({
    address: TOKENS.cNGN,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [account.address],
  });
  console.log("\nFINAL_CNGN_BALANCE:", (Number(cngnBal) / 1e6).toFixed(2), "cNGN");
  console.log("SUMMARY_JSON:", JSON.stringify({ agent: account.address, hop1, hop2, cngn_balance: (Number(cngnBal) / 1e6).toFixed(2) }));
}

main().catch((err) => {
  console.error("TEXTILE_FX_ERR:", err?.shortMessage || err?.message || err);
  process.exit(1);
});
