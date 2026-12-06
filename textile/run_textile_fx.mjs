/**
 * Arcanum Celo x402 Radar Agent — Textile FX Stablecoin Corridors (Celo Mainnet 42220)
 * User-triggered CLI & API worker for converting USD stablecoin revenue into a local stablecoin
 * (cNGN, wBRL, wARS, or IDRX) via Textile FX v2 RFQ (https://api.textilecredit.com/v2) and
 * paying out the local stablecoin to a specified recipient address.
 *
 * Usage:
 *   node run_textile_fx.mjs --amount 1.00 --currency cNGN --recipient 0x78b9C6B91EB7E5898dc2C0d0896ab374ED0F23F5
 *   node run_textile_fx.mjs --amount 1000 --currency cNGN --recipient 0x78b9... --payout-only
 *
 * Requires CELO_AGENT_PRIVATE_KEY in environment or ../.env (never printed).
 * Every on-chain transaction carries our ERC-8021 attribution suffix (celo_f15a73f8eb27).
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
  parseUnits,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";
import { toDataSuffix } from "@celo/attribution-tags";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API_BASE = "https://api.textilecredit.com/v2";
const CHAIN_ID = 42220;
const TAG = "celo_f15a73f8eb27";

const TOKENS = {
  CELO: { address: "0x471EcE3750Da237f93B8E339c536989b8978a438", decimals: 18 },
  USDT: { address: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", decimals: 6 },
  cNGN: { address: "0xf6829d7393dae24509eb1e52ee8e572e2e271a4f", decimals: 6 },
  wBRL: { address: "0xd76f5faf6888e24d9f04bf92a0c8b921fe4390e0", decimals: 18 },
  wARS: { address: "0x0dc4f92879b7670e5f4e4e6e3c801d229129d90d", decimals: 18 },
  IDRX: { address: "0x18bc5bcc660cf2b9ce3cd51a404afe1a0cbd3c22", decimals: 2 },
};

const ERC20_ABI = parseAbi([
  "function transfer(address to, uint256 amount) returns (bool)",
  "function balanceOf(address account) view returns (uint256)",
]);

function parseArgs(argv) {
  const out = { amount: "1.00", currency: "cNGN", recipient: "", payoutOnly: false, fundCelo: "0" };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--amount" && argv[i + 1]) out.amount = argv[++i];
    else if (argv[i] === "--currency" && argv[i + 1]) out.currency = argv[++i];
    else if (argv[i] === "--recipient" && argv[i + 1]) out.recipient = argv[++i];
    else if (argv[i] === "--fund-celo" && argv[i + 1]) out.fundCelo = argv[++i];
    else if (argv[i] === "--payout-only") out.payoutOnly = true;
  }
  return out;
}

function normalizePk(pk) {
  return pk.startsWith("0x") ? pk : `0x${pk}`;
}

function loadAgentKey() {
  if (process.env.CELO_AGENT_PRIVATE_KEY) return normalizePk(process.env.CELO_AGENT_PRIVATE_KEY.trim());
  const localEnv = path.resolve(__dirname, "../.env");
  if (fs.existsSync(localEnv)) {
    for (const line of fs.readFileSync(localEnv, "utf8").split("\n")) {
      if (line.trim().startsWith("CELO_AGENT_PRIVATE_KEY=")) {
        const val = line.split("=", 2)[1].trim();
        if (val) return normalizePk(val);
      }
    }
  }
  throw new Error("CELO_AGENT_PRIVATE_KEY not set in environment or ../.env");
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

async function checkBlockscout(label, txHash) {
  if (!txHash) return null;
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

async function executeTextileHop({ label, sellToken, buyToken, sellAmount, account, pubClient, walletClient, dataSuffix }) {
  console.log(`\n=== ${label} ===`);
  const takerProof = await signTakerProof(account);
  const r = await fetch(`${API_BASE}/rfq/request`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chainId: CHAIN_ID,
      sellToken,
      buyToken,
      sellAmount: sellAmount.toString(),
      taker: account.address,
      takerProof,
    }),
  });
  const json = await r.json();
  if (!r.ok || !json?.data) {
    throw new Error(`RFQ request failed (${r.status}): ${JSON.stringify(json)}`);
  }
  const q = json.data;
  const rfqId = q.rfqId || q.id;
  const sellAmt = q.quote?.sellAmount || sellAmount.toString();
  const buyAmt = q.quote?.buyAmount || "0";
  const txMap = q.transactions || {};
  const txs = [];
  if (txMap.approval) txs.push({ label: "approval", ...txMap.approval });
  if (txMap.swap) txs.push({ label: "swap", ...txMap.swap });
  if (!txs.length) throw new Error(`No approval/swap in RFQ response`);

  console.log("  RFQ_ID:", rfqId, "reactor:", txMap.swap?.to, "sellAmount:", sellAmt, "buyAmount:", buyAmt);

  const hashes = [];
  for (let i = 0; i < txs.length; i++) {
    const txObj = txs[i];
    const rawData = (txObj.data || "0x").startsWith("0x") ? (txObj.data || "0x") : `0x${txObj.data}`;
    const taggedData = `${rawData}${dataSuffix.slice(2)}`;
    const value = txObj.value ? BigInt(txObj.value) : 0n;
    const hash = await walletClient.sendTransaction({ to: txObj.to, value, data: taggedData });
    const receipt = await pubClient.waitForTransactionReceipt({ hash });
    console.log(`  TX_${i + 1} (${txObj.label}):`, hash, "status:", receipt.status);
    hashes.push({ label: txObj.label, hash });
  }
  return { rfqId, reactor: txMap.swap?.to, sellAmount: sellAmt, buyAmount: buyAmt, hashes, swapHash: hashes[hashes.length - 1].hash };
}

async function main() {
  const args = parseArgs(process.argv);
  const target = TOKENS[args.currency];
  if (!target) throw new Error(`Unsupported currency: ${args.currency}. Use cNGN, wBRL, wARS, or IDRX.`);
  if (!args.recipient || !args.recipient.startsWith("0x") || args.recipient.length !== 42) {
    throw new Error("Valid --recipient 0x... address is required.");
  }

  const pk = loadAgentKey();
  const account = privateKeyToAccount(pk);
  if (args.recipient.toLowerCase() === account.address.toLowerCase()) {
    throw new Error("Recipient must be a user address distinct from the agent wallet.");
  }

  const dataSuffix = toDataSuffix(TAG);
  const pubClient = createPublicClient({ chain: celo, transport: http("https://forno.celo.org") });
  const walletClient = createWalletClient({ account, chain: celo, transport: http("https://forno.celo.org") });

  console.log("Agent Wallet:", account.address, "| Recipient:", args.recipient, "| Currency:", args.currency, "| Tag:", TAG);

  let hop1 = null;
  let hop2 = null;
  let payoutAmountWei = 0n;

  if (args.payoutOnly) {
    payoutAmountWei = parseUnits(args.amount, target.decimals);
    const bal = await pubClient.readContract({ address: target.address, abi: ERC20_ABI, functionName: "balanceOf", args: [account.address] });
    if (bal < payoutAmountWei) {
      throw new Error(`Insufficient ${args.currency} balance for payout: have ${bal}, need ${payoutAmountWei}`);
    }
  } else {
    let usdtToConvert = parseUnits(args.amount, TOKENS.USDT.decimals);
    if (Number(args.fundCelo) > 0) {
      hop1 = await executeTextileHop({
        label: `Hop 1: CELO -> USDT (${args.fundCelo} CELO)`,
        sellToken: TOKENS.CELO.address,
        buyToken: TOKENS.USDT.address,
        sellAmount: parseUnits(args.fundCelo, TOKENS.CELO.decimals),
        account,
        pubClient,
        walletClient,
        dataSuffix,
      });
      // Hop 2 uses Hop 1's actual output with an on-chain balance check
      const liveUsdt = await pubClient.readContract({ address: TOKENS.USDT.address, abi: ERC20_ABI, functionName: "balanceOf", args: [account.address] });
      const hop1Out = BigInt(hop1.buyAmount);
      usdtToConvert = liveUsdt < hop1Out ? liveUsdt : hop1Out;
    } else {
      const liveUsdt = await pubClient.readContract({ address: TOKENS.USDT.address, abi: ERC20_ABI, functionName: "balanceOf", args: [account.address] });
      if (liveUsdt < usdtToConvert) throw new Error(`Insufficient USDT balance: have ${liveUsdt}, need ${usdtToConvert}`);
    }

    hop2 = await executeTextileHop({
      label: `Hop 2: USDT -> ${args.currency} (${usdtToConvert} micro-USDT)`,
      sellToken: TOKENS.USDT.address,
      buyToken: target.address,
      sellAmount: usdtToConvert,
      account,
      pubClient,
      walletClient,
      dataSuffix,
    });
    const liveLocal = await pubClient.readContract({ address: target.address, abi: ERC20_ABI, functionName: "balanceOf", args: [account.address] });
    const hop2Out = BigInt(hop2.buyAmount);
    payoutAmountWei = liveLocal < hop2Out ? liveLocal : hop2Out;
  }

  // Payout local stablecoin to recipient (ERC-8021 tagged)
  console.log(`\n=== Payout: ${payoutAmountWei} (${args.currency} atomic) -> ${args.recipient} ===`);
  const transferData = encodeFunctionData({
    abi: ERC20_ABI,
    functionName: "transfer",
    args: [args.recipient, payoutAmountWei],
  });
  const payoutHash = await walletClient.sendTransaction({
    to: target.address,
    value: 0n,
    data: `${transferData}${dataSuffix.slice(2)}`,
  });
  const payoutReceipt = await pubClient.waitForTransactionReceipt({ hash: payoutHash });
  console.log("  PAYOUT_TX:", payoutHash, "status:", payoutReceipt.status);

  console.log("\n--- BLOCKSCOUT VERIFICATION ---");
  if (hop1) for (const h of hop1.hashes) await checkBlockscout(`HOP1_${h.label}`, h.hash);
  if (hop2) for (const h of hop2.hashes) await checkBlockscout(`HOP2_${h.label}`, h.hash);
  await checkBlockscout(`PAYOUT_${args.currency}`, payoutHash);

  console.log("\nSUMMARY_JSON:", JSON.stringify({
    agent: account.address,
    recipient: args.recipient,
    currency: args.currency,
    payout_atomic: payoutAmountWei.toString(),
    hop1,
    hop2,
    payout_tx: payoutHash,
  }));
}

main().catch((err) => {
  console.error("TEXTILE_FX_ERR:", err?.shortMessage || err?.message || err);
  process.exit(1);
});
