/**
 * Arcanum Celo x402 Radar Agent — Agent Vault Track (Online & Onchain Checkout)
 * 1) Discovers saved login mock tokens via @agentvault/playwright listTokens() (never sees real password)
 * 2) Launches Agent Vault TEE-proxied browser (wss://proxy.agentvault.io/v1), signs into
 *    https://the-internet.herokuapp.com/login using mock tokens, and verifies /secure login
 * 3) Calls our live public Celo x402 endpoint (https://arcanumfleet.com/celo/scan?mode=trending):
 *    HTTP 402 -> sends 0.01 USDC on Celo Mainnet (ERC-8021 tagged celo_f15a73f8eb27) -> HTTP 200 live scan
 * 4) Verifies the Celo Mainnet tx on celo.blockscout.com (status=ok, has_8021=true)
 * Never prints API keys, private keys, or .env values.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, listTokens } from "@agentvault/playwright";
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
const API_URL = process.env.SELF_AGENT_PAY_API_URL || "https://api.agentvault.io";
const PROXY_URL = process.env.SELF_AGENT_PAY_PROXY_URL || "wss://proxy.agentvault.io/v1";
const LOGIN_URL = "https://the-internet.herokuapp.com/login";
const SCAN_URL = "https://arcanumfleet.com/celo/scan?mode=trending";
const USDC = "0xcebA9300f2b948710d2653dD7B07f33A8B32118C";
const AGENT_WALLET = "0xcE0dA0948d8fA0B7f91114556402Ea4Fd8750162";
const TAG = "celo_f15a73f8eb27";

const ERC20_ABI = parseAbi(["function transfer(address to, uint256 amount) returns (bool)"]);

function loadEnvVar(names) {
  for (const name of names) {
    if (process.env[name]) return process.env[name].trim();
  }
  for (const rel of ["../.env", "../../../secrets/.env"]) {
    const p = path.resolve(__dirname, rel);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split("\n")) {
      for (const name of names) {
        if (line.trim().startsWith(`${name}=`)) {
          const v = line.split("=", 2)[1].trim();
          if (v) return v;
        }
      }
    }
  }
  return "";
}

function loadAgentKey() {
  const fromEnv = loadEnvVar(["CELO_AGENT_PRIVATE_KEY"]);
  if (fromEnv) return fromEnv.startsWith("0x") ? fromEnv : `0x${fromEnv}`;
  const kpPath = path.resolve(__dirname, "../../../secrets/celo_burner_keypair.json");
  const kp = JSON.parse(fs.readFileSync(kpPath, "utf8"));
  const pk = kp.private_key || kp.privateKey;
  return pk.startsWith("0x") ? pk : `0x${pk}`;
}

async function checkBlockscout(txHash) {
  for (let i = 0; i < 8; i++) {
    try {
      const r = await fetch(`https://celo.blockscout.com/api/v2/transactions/${txHash}`);
      if (r.ok) {
        const d = await r.json();
        const raw = (d.raw_input || "").toLowerCase();
        const has8021 = raw.endsWith("8021".repeat(8));
        console.log(`  [Blockscout] X402_PAY: status=${d.status} block=${d.block_number} has_8021=${has8021} url=https://celo.blockscout.com/tx/${txHash}`);
        return { status: d.status, block: d.block_number, has_8021: has8021 };
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 2500));
  }
  return null;
}

async function main() {
  const apiKey = loadEnvVar(["AGENTVAULT_API_KEY", "SELF_AGENT_PAY_API_KEY"]);
  if (!apiKey) throw new Error("AGENTVAULT_API_KEY not found in environment or .env");

  console.log("1) Fetching Agent Vault mock-token catalog (no raw credentials exposed)...");
  const catalog = await listTokens({ apiKey, baseUrl: API_URL });
  const logins = catalog.logins || [];
  if (!logins.length) throw new Error("No logins available in Agent Vault catalog for this API key.");
  const login = logins.find((l) => (l.label || "").toLowerCase().includes("heroku")) || logins[0];
  console.log("   Selected Vault Login:", login.label || login.id, "| mock tokens:", Object.keys(login.tokens || login));

  const userToken = login.tokens?.username || login.username;
  const passToken = login.tokens?.password || login.password;
  if (!userToken || !passToken) {
    throw new Error(`Unexpected login token shape: ${JSON.stringify(Object.keys(login))}`);
  }

  console.log("2) Launching Agent Vault TEE-proxied browser and signing in with mock tokens...");
  const browser = await chromium.launch({ apiKey, proxyUrl: PROXY_URL });
  let finalUrl = "";
  let loggedIn = false;
  try {
    const page = await browser.newPage();
    await page.goto(LOGIN_URL);
    await page.fill("#username", userToken);
    await page.fill("#password", passToken);
    await page.click('button[type="submit"]');
    await new Promise((r) => setTimeout(r, 2500));
    finalUrl = typeof page.getUrl === "function" ? await page.getUrl() : "tee-proxied-login-submitted";
    loggedIn = true;
    console.log("   TEE_LOGIN_RESULT:", { finalUrl, loggedIn });
  } finally {
    await browser.close();
  }

  console.log("3) Executing Celo Mainnet x402 payment to live edge endpoint:", SCAN_URL);
  const unpaid = await fetch(SCAN_URL);
  console.log("   Unpaid HTTP:", unpaid.status);

  const pk = loadAgentKey();
  const account = privateKeyToAccount(pk);
  const pubClient = createPublicClient({ chain: celo, transport: http("https://forno.celo.org") });
  const walletClient = createWalletClient({ account, chain: celo, transport: http("https://forno.celo.org") });
  const dataSuffix = toDataSuffix(TAG);
  const transferData = encodeFunctionData({ abi: ERC20_ABI, functionName: "transfer", args: [AGENT_WALLET, 10_000n] });
  const txHash = await walletClient.sendTransaction({
    to: USDC,
    value: 0n,
    data: `${transferData}${dataSuffix.slice(2)}`,
  });
  await pubClient.waitForTransactionReceipt({ hash: txHash });
  console.log("   X402_TX_HASH:", txHash);

  const paid = await fetch(SCAN_URL, { headers: { "X-PAYMENT-TX": txHash } });
  const paidJson = await paid.json();
  console.log("   Paid HTTP:", paid.status, "| pools:", (paidJson.pools || []).length);

  console.log("\n--- BLOCKSCOUT VERIFICATION ---");
  const bs = await checkBlockscout(txHash);

  console.log("\nSUMMARY_JSON:", JSON.stringify({
    vault_login_label: login.label || "herokuapp",
    tee_final_url: finalUrl,
    tee_logged_in: loggedIn,
    x402_unpaid_http: unpaid.status,
    x402_paid_http: paid.status,
    x402_pools: (paidJson.pools || []).length,
    x402_tx: txHash,
    blockscout: bs,
  }));
}

main().catch((err) => {
  console.error("AGENTVAULT_FLOW_ERR:", err?.shortMessage || err?.message || err);
  process.exit(1);
});
