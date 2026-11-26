"""Exercise the browser with a Ganache-backed EIP-1193 test wallet."""

import json
import os
from pathlib import Path
from time import monotonic
from urllib.request import Request, urlopen

from playwright.sync_api import expect, sync_playwright


BASE = "http://127.0.0.1:5173"
RPC = os.environ.get("MEDICAL_GANACHE_URL", "http://127.0.0.1:7545")
FIXTURE = Path(__file__).resolve().parents[2] / "fixtures" / "synthetic" / "record.txt"


def rpc(method, params):
    payload = json.dumps(
        {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}
    ).encode()
    request = Request(RPC, payload, {"Content-Type": "application/json"})
    with urlopen(request, timeout=10) as response:
        return json.load(response)


def run(browser):
    started = monotonic()
    context = browser.new_context(accept_downloads=True)
    context.expose_binding("testRpc", lambda _source, method, params: rpc(method, params))
    accounts = rpc("eth_accounts", [])["result"]
    context.add_init_script(
        """
        (() => {
          let account;
          const listeners = new Map();
          window.useTestWallet = (address) => {
            account = address;
            listeners.get("accountsChanged")?.([address]);
          };
          window.ethereum = {
            on(event, callback) { listeners.set(event, callback); },
            async request({method, params = []}) {
              if (method === "eth_requestAccounts" || method === "eth_accounts") {
                return account ? [account] : [];
              }
              if (method === "personal_sign") {
                method = "eth_sign";
                params = [params[1], params[0]];
              }
              if (method === "eth_sendTransaction" && window.rejectTestTransaction) {
                window.rejectTestTransaction = false;
                throw Object.assign(new Error("User rejected the request"), {code: 4001});
              }
              const response = await window.testRpc(method, params);
              if (response.error) throw Object.assign(new Error(response.error.message), response.error);
              return response.result;
            }
          };
        })();
        """
    )
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(BASE)
    page.wait_for_load_state("networkidle")
    status = page.locator("#status")
    doctor = 3

    def connect(index):
        page.evaluate("address => window.useTestWallet(address)", accounts[index])
        page.locator("#connect").click()
        expect(status).to_contain_text("Contract identity verified")
        expect(page.locator("#connect")).to_be_enabled()

    connect(0)
    page.get_by_role("button", name="03 Providers").click()
    page.locator("#provider-status input").fill(accounts[doctor])
    page.get_by_role("button", name="Look up").click()
    provider_result = page.locator("#provider-result")
    expect(provider_result).not_to_be_empty()
    if "Not enrolled" in provider_result.inner_text():
        page.locator("#enroll input").fill(accounts[doctor])
        page.get_by_role("button", name="Enroll provider").click()
        expect(status).to_contain_text("Confirmed in block")
    else:
        expect(provider_result).to_have_text("Doctor · Active")
    expect(page.locator("#connect")).to_be_enabled()

    connect(1)
    page.get_by_role("button", name="01 My records").click()
    page.locator("#upload-file input").set_input_files(FIXTURE)
    page.evaluate("window.rejectTestTransaction = true")
    page.get_by_role("button", name="Encrypt & register").click()
    expect(status).to_contain_text("Wallet confirmation declined", timeout=20_000)
    page.reload()
    page.wait_for_load_state("networkidle")
    connect(1)
    page.get_by_role("button", name="Refresh file status").click()
    page.get_by_role("button", name="Resume registration").click()
    expect(status).to_contain_text("is linked and ready", timeout=20_000)
    ready = page.locator("#record-list strong").filter(has_text="File ready").first
    record_id = ready.inner_text().split("#")[1].split()[0]

    def request():
        page.get_by_role("button", name="02 Request access").click()
        page.locator("#request input").fill(record_id)
        page.get_by_role("button", name="Request & download").click()

    def consent(button):
        page.get_by_role("button", name="01 My records").click()
        page.locator("#consent input[name=record]").fill(record_id)
        page.locator("#consent input[name=wallet]").fill(accounts[doctor])
        page.get_by_role("button", name=button, exact=True).click()
        expect(status).to_contain_text("Confirmed in block")

    connect(doctor)
    request()
    expect(page.locator("#decision")).to_contain_text("DENIED")
    connect(1)
    consent("Grant access")
    connect(doctor)
    with page.expect_download(timeout=20_000) as download:
        request()
    assert Path(download.value.path()).read_bytes() == FIXTURE.read_bytes()
    expect(page.locator("#decision")).to_contain_text("Download started")
    connect(1)
    consent("Revoke access")
    connect(doctor)
    request()
    expect(page.locator("#decision")).to_contain_text("DENIED")
    page.get_by_role("button", name="04 Audit trail").click()
    page.locator("#audit-filter input[name=record]").fill(record_id)
    page.get_by_role("button", name="Load latest requests").click()
    expect(page.locator("#audit-rows tr")).to_have_count(3)
    assert not errors, errors
    print(f"Browser smoke passed in {monotonic() - started:.1f}s for record #{record_id}: "
          "resume, deny, grant, download, revoke, audit.")
    context.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        channel = os.environ.get("MEDICAL_BROWSER_CHANNEL")
        with playwright.chromium.launch(channel=channel, headless=True) as browser:
            run(browser)
