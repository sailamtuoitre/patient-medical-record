const assert = require("node:assert/strict");
const { ethers } = require("hardhat");

describe("Counter", function () {
  it("starts at zero and persists increments", async function () {
    const counter = await ethers.deployContract("Counter");
    await counter.waitForDeployment();

    assert.equal(await counter.count(), 0n);
    await (await counter.increment()).wait();
    assert.equal(await counter.count(), 1n);
    await (await counter.increment()).wait();
    assert.equal(await counter.count(), 2n);
  });

  it("emits the updated count", async function () {
    const counter = await ethers.deployContract("Counter");
    await counter.waitForDeployment();
    const receipt = await (await counter.increment()).wait();
    const event = receipt.logs
      .map((log) => counter.interface.parseLog(log))
      .find((log) => log && log.name === "Incremented");

    assert.ok(event);
    assert.equal(event.args.newCount, 1n);
  });
});
