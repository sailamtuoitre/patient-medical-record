import { BrowserProvider, Contract, getAddress, isHexString, keccak256 } from "ethers";
import "./style.css";
import { fileApi } from "./file-service.js";

const $ = (id) => document.getElementById(id);
const reasons = ["Unknown record", "Record owner", "Unregistered provider", "Disabled provider", "Missing grant", "Granted provider"];
let manifest, connection, epoch = 0, busy = false, auditCursor;
const short = (value) => `${value.slice(0, 8)}…${value.slice(-6)}`;
function status(message, error = false) {
  $("status").textContent = message;
  $("status").dataset.error = String(error);
}
function controls() {
  document.querySelectorAll("[data-chain]").forEach((button) => { button.disabled = !connection || busy; });
  document.querySelectorAll("[data-admin]").forEach((button) => { button.disabled = !connection?.isAdmin || busy; });
  $("connect").disabled = busy;
}
function clear() {
  epoch++;
  connection?.abort.abort();
  for (const url of connection?.downloads ?? []) URL.revokeObjectURL(url);
  connection = undefined;
  auditCursor = undefined;
  $("account").textContent = "Not connected";
  $("chain").textContent = "Waiting for wallet";
  $("connect").textContent = "Connect MetaMask ↗";
  $("record-list").replaceChildren();
  $("upload-list").replaceChildren();
  $("upload-file").reset();
  $("add-record").reset();
  $("consent").reset();
  $("request").reset();
  $("audit-rows").replaceChildren();
  for (const id of ["decision", "provider-result", "grant-result", "transaction", "admin-note"]) $(id).textContent = "";
  controls();
}
function current(context) {
  if (context.epoch !== epoch) throw new Error("Wallet changed. Reconnect and retry.");
}
function positiveId(value, allowZero = false) {
  if (!/^\d+$/.test(value) || (!allowZero && BigInt(value) === 0n)) throw new Error("Enter a valid record ID.");
  return BigInt(value);
}
function errorMessage(error) {
  if (error.code === "ACTION_REJECTED" || error.code === 4001) return "Wallet confirmation declined. Check the transaction status and pending uploads before retrying.";
  return error.revert?.name || error.shortMessage || error.message || "Operation failed.";
}
// Every asynchronous action owns an epoch. Account/network changes invalidate its UI updates.
async function action(work, requiresConnection = true) {
  if (busy) return;
  const token = epoch;
  busy = true;
  controls();
  try {
    if (requiresConnection && !connection) throw new Error("Connect your wallet first.");
    await work(connection);
  } catch (error) {
    if (token === epoch) status(errorMessage(error), true);
  } finally {
    busy = false;
    controls();
  }
}
// Revalidate chain and deployment identity before transactions and reads. A manifest from an
// ephemeral Hardhat deployment will fail here once that temporary chain disappears.
async function validate(context) {
  current(context);
  const chain = BigInt(await window.ethereum.request({ method: "eth_chainId" }));
  if (chain !== BigInt(manifest.chainId)) throw new Error(`Wrong network. Select chain ${manifest.chainId} in MetaMask.`);
  const accounts = await window.ethereum.request({ method: "eth_accounts" });
  if (!accounts[0] || getAddress(accounts[0]) !== context.account) throw new Error("Wallet account changed. Reconnect.");
  const receipt = await context.provider.getTransactionReceipt(manifest.deploymentTransactionHash);
  const block = await context.provider.getBlock(Number(manifest.deploymentBlockNumber));
  const code = await context.provider.getCode(manifest.registryAddress);
  if (!receipt || receipt.status !== 1 || receipt.contractAddress?.toLowerCase() !== manifest.registryAddress.toLowerCase() ||
      receipt.blockHash !== manifest.deploymentBlockHash || block?.hash !== manifest.deploymentBlockHash ||
      code === "0x" || keccak256(code) !== manifest.runtimeCodeHash) {
    throw new Error("Deployment mismatch. Redeploy to the running network and restart the frontend.");
  }
  current(context);
}
async function connect() {
  if (!manifest) throw new Error("Deployment configuration is unavailable. Deploy and restart the frontend.");
  if (!window.ethereum) throw new Error("Install MetaMask to connect a wallet.");
  const token = epoch;
  await window.ethereum.request({ method: "eth_requestAccounts" });
  if (token !== epoch) throw new Error("Wallet changed while connecting. Try again.");
  const provider = new BrowserProvider(window.ethereum);
  const signer = await provider.getSigner();
  const context = { provider, signer, account: await signer.getAddress(), epoch: token,
    abort: new AbortController(), downloads: new Set(), uploads: [], owned: [] };
  await validate(context);
  context.contract = new Contract(manifest.registryAddress, manifest.abi, signer);
  const administrator = await context.contract.administrator();
  current(context);
  context.isAdmin = administrator.toLowerCase() === context.account.toLowerCase();
  connection = context;
  $("account").textContent = context.account;
  $("chain").textContent = `Chain ${manifest.chainId}`;
  $("connect").textContent = "Reconnect wallet ↗";
  $("admin-note").textContent = `Administrator: ${administrator}. ${context.isAdmin ? "This wallet can manage enrollment." : "Switch to that wallet to manage enrollment."}`;
  status("Wallet connected. Contract identity verified.");
  await loadRecords(context);
}
async function transact(context, method, args) {
  await validate(context);
  status("Confirm the transaction in MetaMask…");
  const tx = await context.contract[method](...args);
  current(context);
  $("transaction").textContent = `Transaction: ${tx.hash}`;
  status("Transaction submitted. Waiting for confirmation…");
  const receipt = await tx.wait();
  current(context);
  if (receipt.status !== 1) throw new Error("Transaction reverted.");
  status(`Confirmed in block ${receipt.blockNumber}.`);
  return receipt;
}
// Paginate RPC queries instead of issuing one unbounded request across all deployment history.
async function logs(context, filter, from, to) {
  const result = [];
  for (let start = from; start <= to; start += 2000) {
    result.push(...await context.contract.queryFilter(filter, start, Math.min(to, start + 1999)));
    current(context);
  }
  return result;
}
async function loadRecords(context) {
  await validate(context);
  const end = Number(BigInt(await window.ethereum.request({ method: "eth_blockNumber" })));
  const entries = await logs(context, context.contract.filters.RecordAdded(null, context.account), Number(manifest.deploymentBlockNumber), end);
  context.owned = entries.reverse();
  const nodes = [];
  for (const entry of context.owned) {
    const record = await context.contract.getRecord(entry.args.recordId);
    current(context);
    const article = document.createElement("article");
    article.className = "record";
    const title = document.createElement("strong");
    const ready = context.uploads.some((upload) => upload.recordId === String(entry.args.recordId) && upload.state === "bound");
    title.textContent = `Record #${entry.args.recordId} · ${ready ? "File ready" : "Registered on chain"}`;
    const metadata = document.createElement("p");
    metadata.textContent = `CID: ${record.cid}\nCiphertext hash: ${record.ciphertextHash}`;
    metadata.style.whiteSpace = "pre-wrap";
    article.append(title, metadata);
    nodes.push(article);
  }
  current(context);
  if (!nodes.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No records registered by this wallet. Upload a synthetic file to start.";
    nodes.push(empty);
  }
  $("record-list").replaceChildren(...nodes);
}
function form(id, callback) {
  $(id).addEventListener("submit", (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const choice = event.submitter?.value;
    action((context) => callback(context, data, choice));
  });
}
async function signIn(context) {
  current(context);
  if (context.session?.expires > Date.now() + 5000) return context.session.token;
  await validate(context);
  status("Sign the file service message in MetaMask…");
  const challenge = await (await fileApi(context, "/auth/challenge", { wallet: context.account })).json();
  current(context);
  if (challenge.deploymentInstance !== manifest.deploymentInstance) throw new Error("File service uses a different deployment. Restart it with the current manifest.");
  const signature = await context.signer.signMessage(challenge.message);
  current(context);
  const session = await (await fileApi(context, "/auth/verify",
    { id: challenge.id, message: challenge.message, signature })).json();
  current(context);
  if (session.wallet !== context.account || session.deploymentInstance !== manifest.deploymentInstance) {
    throw new Error("File session does not match this wallet and deployment.");
  }
  context.session = session;
  return session.token;
}
async function refreshUploads(context, token) {
  context.uploads = await (await fileApi(context, "/uploads", undefined, token)).json();
  current(context);
  await loadRecords(context);
  const pending = context.uploads.filter((upload) => upload.state === "pending");
  $("upload-list").replaceChildren(...pending.map((upload) => {
    const row = document.createElement("div");
    row.className = "record";
    const text = document.createElement("p");
    text.textContent = `Pending upload · ${short(upload.cid)}`;
    const button = document.createElement("button");
    button.dataset.chain = "";
    button.textContent = "Resume registration";
    button.onclick = () => action(async (active) => {
      const session = await signIn(active);
      await registerUpload(active, session, upload);
    });
    row.append(text, button);
    return row;
  }));
  controls();
}
async function registerUpload(context, token, upload) {
  await loadRecords(context);
  const existing = context.owned.find(({ args }) => args.cid === upload.cid && args.ciphertextHash === upload.ciphertextHash);
  let recordId, transactionHash;
  if (existing) {
    recordId = String(existing.args.recordId);
    transactionHash = existing.transactionHash;
  } else {
    const receipt = await transact(context, "addRecord", [upload.ciphertextHash, upload.cid]);
    const added = receipt.logs.filter((log) => log.address.toLowerCase() === manifest.registryAddress.toLowerCase())
      .map((log) => context.contract.interface.parseLog(log)).find((entry) => entry?.name === "RecordAdded");
    if (!added) throw new Error("Registration event missing. Refresh and resume the upload.");
    recordId = String(added.args.recordId);
    transactionHash = receipt.hash;
  }
  status(`Linking file to record #${recordId}…`);
  token = await signIn(context);
  await fileApi(context, `/uploads/${upload.uploadId}/finalize`, { recordId, transactionHash }, token);
  await refreshUploads(context, token);
  current(context);
  status(`Record #${recordId} is linked and ready to request.`);
}
form("upload-file", async (context, data) => {
  if (!data.file?.size || data.file.size > 10 * 1024 * 1024) throw new Error("Choose a synthetic file between 1 byte and 10 MiB.");
  const token = await signIn(context);
  const body = new FormData();
  body.set("file", data.file, "record.bin");
  status("Encrypting and pinning your synthetic file…");
  const upload = await (await fileApi(context, "/uploads", body, token)).json();
  current(context);
  $("upload-file").reset();
  await refreshUploads(context, token);
  await registerUpload(context, token, upload);
});
$("refresh-uploads").onclick = () => action(async (context) => {
  await refreshUploads(context, await signIn(context));
  status("File readiness and pending uploads refreshed.");
});
form("add-record", async (context, data) => {
  if (!isHexString(data.hash, 32) || /^0x0{64}$/i.test(data.hash)) throw new Error("Enter a nonzero 32-byte ciphertext hash.");
  const bytes = new TextEncoder().encode(data.cid).length;
  if (!bytes || bytes > 128) throw new Error("CID must contain 1–128 bytes.");
  await transact(context, "addRecord", [data.hash, data.cid]);
  await loadRecords(context);
});
form("consent", async (context, data, choice) => {
  await transact(context, choice === "revoke" ? "revokeAccess" : "grantAccess", [positiveId(data.record), getAddress(data.wallet)]);
});
$("check-grant").onclick = () => action(async (context) => {
  const data = Object.fromEntries(new FormData($("consent")));
  const id = positiveId(data.record), wallet = getAddress(data.wallet);
  await validate(context);
  const [grant, allowed] = await Promise.all([context.contract.hasExplicitGrant(id, wallet), context.contract.canAccess(id, wallet)]);
  current(context);
  $("grant-result").textContent = `Explicit grant: ${grant ? "yes" : "no"}. Current access: ${allowed ? "allowed" : "denied"}.`;
});
form("request", async (context, data) => {
  const id = positiveId(data.record, true);
  $("decision").textContent = "";
  const receipt = await transact(context, "requestAccess", [id]);
  const events = receipt.logs.filter((log) => log.address.toLowerCase() === manifest.registryAddress.toLowerCase())
    .map((log) => context.contract.interface.parseLog(log)).filter((event) => event?.name === "AccessRequested");
  if (events.length !== 1) throw new Error("Expected one access decision in the receipt.");
  const decision = events[0].args;
  if (decision.recordId !== id || decision.requester.toLowerCase() !== context.account.toLowerCase()) throw new Error("Access decision mismatch.");
  const result = `Request #${decision.requestId}: ${decision.allowed ? "ALLOWED" : "DENIED"} · ${reasons[Number(decision.reason)]}.`;
  $("decision").textContent = result;
  $("decision").className = decision.allowed ? "allowed" : "denied";
  if (!decision.allowed) return;
  const token = await signIn(context);
  status("Checking current permission and downloading…");
  const response = await fileApi(context, `/records/${id}/deliver`, {
    requestId: String(decision.requestId), transactionHash: receipt.hash,
  }, token);
  const blob = await response.blob();
  current(context);
  const url = URL.createObjectURL(blob);
  context.downloads.add(url);
  const link = document.createElement("a");
  link.href = url;
  link.download = `record-${id}.bin`;
  link.click();
  setTimeout(() => { URL.revokeObjectURL(url); context.downloads.delete(url); }, 30_000);
  $("decision").textContent = `${result} Download started.`;
  status(`Verified file for record #${id}.`);
});
form("enroll", (context, data) => transact(context, "registerProvider", [getAddress(data.wallet), Number(data.kind)]));
form("provider-status", (context, data, choice) => transact(context, "setProviderActive", [getAddress(data.wallet), choice === "enable"]));
$("lookup-provider").onclick = () => action(async (context) => {
  const wallet = getAddress(new FormData($("provider-status")).get("wallet"));
  await validate(context);
  const provider = await context.contract.getProvider(wallet);
  current(context);
  $("provider-result").textContent = `${["Not enrolled", "Doctor", "Hospital"][Number(provider.kind)]} · ${provider.active ? "Active" : "Inactive"}`;
});
async function loadAudit(context, reset) {
  await validate(context);
  const data = Object.fromEntries(new FormData($("audit-filter")));
  const record = data.record ? positiveId(data.record, true) : null;
  const wallet = data.wallet ? getAddress(data.wallet) : null;
  const end = reset || auditCursor === undefined ? await context.provider.getBlockNumber() : auditCursor;
  const floor = Number(manifest.deploymentBlockNumber);
  if (end < floor) { status("No older deployment blocks."); return; }
  const start = Math.max(floor, end - 1999);
  const entries = await context.contract.queryFilter(context.contract.filters.AccessRequested(null, record, wallet), start, end);
  current(context);
  if (reset) $("audit-rows").replaceChildren();
  for (const entry of entries.reverse()) {
    const row = document.createElement("tr");
    const args = entry.args;
    for (const text of [`#${args.requestId} / #${args.recordId}`, args.requester, `${args.allowed ? "Allowed" : "Denied"} · ${reasons[Number(args.reason)]}`, String(entry.blockNumber)]) {
      const cell = document.createElement("td");
      cell.textContent = text;
      row.append(cell);
    }
    $("audit-rows").append(row);
  }
  auditCursor = start - 1;
  status(`Scanned blocks ${start}–${end}: ${entries.length} access decisions. Use “Load older blocks” to continue.`);
}
form("audit-filter", (context) => loadAudit(context, true));
$("older").onclick = () => action((context) => loadAudit(context, false));
$("audit-filter").addEventListener("input", () => { auditCursor = undefined; $("audit-rows").replaceChildren(); });
$("connect").onclick = () => { clear(); action(connect, false); };
$("refresh-records").onclick = () => action((context) => loadRecords(context));
document.querySelectorAll("[data-tab]").forEach((button) => {
  button.onclick = () => {
    document.querySelectorAll(".panel").forEach((panel) => { panel.hidden = panel.id !== button.dataset.tab; });
    document.querySelectorAll("[data-tab]").forEach((tab) => tab.setAttribute("aria-selected", String(tab === button)));
    $("section-name").textContent = button.querySelector("span").textContent.toUpperCase();
  };
});
if (window.ethereum?.on) {
  for (const event of ["accountsChanged", "chainChanged", "disconnect"]) {
    window.ethereum.on(event, () => { clear(); status("Wallet or network changed. Reconnect to verify the deployment."); });
  }
}
clear();
try {
  const response = await fetch("/deployment.json", { cache: "no-store" });
  if (!response.ok) throw new Error("Missing deployment configuration.");
  manifest = await response.json();
  if (!manifest.abi || !manifest.deploymentBlockHash || !manifest.runtimeCodeHash) throw new Error("Incomplete deployment configuration.");
  $("registry").textContent = short(manifest.registryAddress);
  $("registry").title = manifest.registryAddress;
  status(`Ready for chain ${manifest.chainId}. Connect MetaMask to verify the deployed registry.`);
} catch (error) { status(error.message, true); }
