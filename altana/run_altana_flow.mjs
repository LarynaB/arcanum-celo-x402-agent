/**
 * Arcanum Celo x402 Radar Agent — Altana Smart Agentic Wallet Flow (Celo Mainnet 42220)
 * 1) Provision a fresh EIP-7702 Altana smart wallet (nonce 0) funded from the payer wallet (ERC-8021 tagged)
 * 2) Grant a scoped session key: 0.05 USDC/day cap, allowlisted only to USDC transfer(), 24h expiry
 * 3) Execute one 0.01 USDC x402 payment to Agent wallet 0xcE0d...0162 via the session key
 * 4) Revoke the session key on-chain
 * 5) Verify all txs on celo.blockscout.com (status + ERC-8021 8021x8 marker)
 * Never prints private keys or .env values.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createClient,
  CELO,
  signerFromPrivateKey,
} from "@altananetwork/sdk";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  http,
  parseAbi,
  parseEther,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";
import { toDataSuffix } from "@celo/attribution-tags";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const USDC = "0xcebA9300f2b948710d2653dD7B07f33A8B32118C";
const AGENT_WALLET = "0xcE0dA0948d8fA0B7f91114556402Ea4Fd8750162";
const TAG = "celo_f15a73f8eb27";

const ERC20_ABI = parseAbi([
  "function transfer(address to, uint256 amount) returns (bool)",
  "function balanceOf(address account) view returns (uint256)",
]);

function loadPayerKey() {
  if (process.env.CELO_PAYER_PRIVATE_KEY) return process.env.CELO_PAYER_PRIVATE_KEY.trim();
  const envPath = path.resolve(__dirname, "../../../secrets/.env");
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
      if (line.trim().startsWith("CELO_PAYER_PRIVATE_KEY=")) {
        return line.split("=", 2)[1].trim();
      }
    }
  }
  throw new Error("CELO_PAYER_PRIVATE_KEY not found");
}

function loadOrCreateAltanaOwnerKey() {
  if (process.env.CELO_ALTANA_OWNER_KEY) return normalizePk(process.env.CELO_ALTANA_OWNER_KEY.trim());
  const keyPath = path.resolve(__dirname, "../../../secrets/celo_altana_owner.key");
  if (fs.existsSync(keyPath)) {
    return normalizePk(fs.readFileSync(keyPath, "utf8").trim());
  }
  const fresh = generatePrivateKey();
  fs.writeFileSync(keyPath, `${fresh}\n`, { mode: 0o600 });
  return fresh;
}

function normalizePk(pk) {
  return pk.startsWith("0x") ? pk : `0x${pk}`;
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
        const raw = (d.raw_input || "").toLowerCase();
        const has8021 = raw.endsWith("8021".repeat(8));
        console.log(`  [Blockscout] ${label}: status=${d.status} block=${d.block_number} has_8021=${has8021} url=https://celo.blockscout.com/tx/${txHash}`);
        return;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 2500));
  }
  console.log(`  [Blockscout] ${label}: pending indexing (url=https://celo.blockscout.com/tx/${txHash})`);
}

async function main() {
  const payerPk = normalizePk(loadPayerKey());
  const payerAccount = privateKeyToAccount(payerPk);
  const altanaOwnerPk = loadOrCreateAltanaOwnerKey();
  const dataSuffix = toDataSuffix(TAG);

  const pubClient = createPublicClient({ chain: celo, transport: http("https://forno.celo.org") });
  const payerWallet = createWalletClient({ account: payerAccount, chain: celo, transport: http("https://forno.celo.org") });

  const client = createClient({
    chains: [CELO],
    appCode: TAG,
  });
  const ownerSigner = signerFromPrivateKey(altanaOwnerPk);
  const sessionKeyPath = path.resolve(__dirname, "../../../secrets/celo_altana_session.key");
  const sessionPk = fs.existsSync(sessionKeyPath)
    ? normalizePk(fs.readFileSync(sessionKeyPath, "utf8").trim())
    : (() => { const k = generatePrivateKey(); fs.writeFileSync(sessionKeyPath, `${k}\n`, { mode: 0o600 }); return k; })();
  const sessionSigner = signerFromPrivateKey(sessionPk);

  console.log("1) Creating Altana Smart Wallet on Celo Mainnet (appCode:", TAG, ")...");
  const wallet = await client.createWallet({ signer: ownerSigner });
  console.log("   ALTANA_WALLET_ADDRESS:", wallet.address);

  // Fund the fresh Altana smart wallet from the payer wallet (ERC-8021 tagged)
  let fundCeloHash = "";
  let fundUsdcHash = "";
  const [celoBal, usdcBal] = await Promise.all([
    pubClient.getBalance({ address: wallet.address }),
    pubClient.readContract({ address: USDC, abi: ERC20_ABI, functionName: "balanceOf", args: [wallet.address] }),
  ]);
  if (celoBal < parseEther("1.0")) {
    console.log("   Funding Altana wallet with 25.0 CELO from payer (ERC-8021 tagged)...");
    fundCeloHash = await payerWallet.sendTransaction({
      to: wallet.address,
      value: parseEther("25"),
      data: dataSuffix,
    });
    await pubClient.waitForTransactionReceipt({ hash: fundCeloHash });
    console.log("   FUND_CELO_TX:", fundCeloHash);
  }
  if (usdcBal < 10_000n) {
    console.log("   Funding Altana wallet with 0.01 USDC from payer (ERC-8021 tagged)...");
    const usdcTransferData = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: "transfer",
      args: [wallet.address, 10_000n],
    });
    fundUsdcHash = await payerWallet.sendTransaction({
      to: USDC,
      value: 0n,
      data: `${usdcTransferData}${dataSuffix.slice(2)}`,
    });
    await pubClient.waitForTransactionReceipt({ hash: fundUsdcHash });
    console.log("   FUND_USDC_TX:", fundUsdcHash);
  }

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
  const grantTx = grantRes.transactionHash || grantRes.txHash || grantRes.hash || grantRes.receipt?.transactionHash || "";
  console.log("   GRANT_SESSION_TX:", grantTx || JSON.stringify(Object.keys(grantRes)));

  // 3) Pay 0.01 USDC to Agent wallet via session key
  console.log("3) Executing 0.01 USDC x402 payment via Altana Session Key...");
  const payData = encodeFunctionData({
    abi: ERC20_ABI,
    functionName: "transfer",
    args: [AGENT_WALLET, 10_000n], // 0.01 USDC
  });
  const payRes = await client.execute({
    session,
    calls: [{ to: USDC, value: 0n, data: payData }],
  });
  const payTx = payRes.transactionHash || payRes.txHash || payRes.hash || payRes.receipt?.transactionHash || "";
  console.log("   PAY_X402_TX:", payTx || JSON.stringify(payRes));

  // 4) Revoke session key on-chain
  console.log("4) Revoking Altana Session Key on-chain...");
  const revokeRes = await client.revokeSession({
    wallet,
    signer: ownerSigner,
    session,
  });
  const revokeTx = revokeRes.transactionHash || revokeRes.txHash || revokeRes.hash || revokeRes.receipt?.transactionHash || "";
  console.log("   REVOKE_SESSION_TX:", revokeTx || JSON.stringify(revokeRes));

  console.log("\n--- BLOCKSCOUT VERIFICATION ---");
  await checkBlockscout("FUND_CELO", fundCeloHash);
  await checkBlockscout("FUND_USDC", fundUsdcHash);
  await checkBlockscout("GRANT_SESSION", grantTx);
  await checkBlockscout("PAY_0.01_USDC", payTx);
  await checkBlockscout("REVOKE_SESSION", revokeTx);

  console.log("\nSUMMARY_JSON:", JSON.stringify({
    altana_wallet: wallet.address,
    spend_cap: "0.05 USDC / day",
    allowlist: `${USDC}::transfer(address,uint256)`,
    expiry_unix: expiry,
    fund_celo_tx: fundCeloHash,
    fund_usdc_tx: fundUsdcHash,
    grant_tx: grantTx,
    pay_tx: payTx,
    revoke_tx: revokeTx,
  }));
}

main().catch((err) => {
  console.error("ALTANA_FLOW_ERR:", err?.shortMessage || err?.message || err);
  process.exit(1);
});
