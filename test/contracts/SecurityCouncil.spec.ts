import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { toFunctionSelector, zeroAddress, type Hex } from "viem";

import { startChain } from "../helpers/chain";
import { addr } from "../helpers/constants";

const chain = await startChain();
const { deployContract, loadFixture, assertions } = chain;
const [deployer, owner, alice] = chain.walletClients;
const asOwner = { account: owner.account };

after(() => chain.stop());

function interfaceId(signatures: string[]): Hex {
  const id = signatures
    .map((signature) =>
      Number.parseInt(toFunctionSelector(signature).slice(2), 16)
    )
    .reduce((a, b) => (a ^ b) >>> 0, 0);
  return `0x${id.toString(16).padStart(8, "0")}`;
}

const ISecurityCouncil = interfaceId(["isPaused(address)"]);
const IERC165 = interfaceId(["supportsInterface(bytes4)"]);

const moduleA = addr(1);
const moduleB = addr(2);

async function setup() {
  const council = await deployContract("SecurityCouncil", [
    owner.account.address,
  ]);
  return { council };
}

describe("SecurityCouncil", () => {
  describe("deployment", () => {
    it("fixes the owner and starts completely unpaused", async () => {
      const { council } = await loadFixture(setup);
      assert.equal(await council.read.owner(), owner.account.address);
      assert.equal(await council.read.allPaused(), false);
      assert.equal(await council.read.modulePaused([moduleA]), false);
      assert.equal(await council.read.isPaused([moduleA]), false);
    });

    it("reverts with InvalidOwner when deployed with the zero address", async () => {
      const { council } = await loadFixture(setup);
      await assertions.revertWithCustomErrorWithArgs(
        deployContract("SecurityCouncil", [zeroAddress]),
        council,
        "InvalidOwner",
        [zeroAddress]
      );
    });
  });

  describe("ERC-165", () => {
    const ids: [string, Hex, boolean][] = [
      ["ISecurityCouncil", ISecurityCouncil, true],
      ["IERC165", IERC165, true],
      ["0xffffffff", "0xffffffff", false],
      ["0xdeadbeef", "0xdeadbeef", false],
    ];

    for (const [name, id, expected] of ids) {
      it(`supportsInterface(${name}) returns ${expected}`, async () => {
        const { council } = await loadFixture(setup);
        assert.equal(await council.read.supportsInterface([id]), expected);
      });
    }
  });

  describe("access control", () => {
    for (const [name, args] of [
      ["pause", [moduleA]],
      ["unpause", [moduleA]],
      ["pauseAll", []],
      ["unpauseAll", []],
    ] as const) {
      it(`${name} reverts with NotOwner when caller is not the owner`, async () => {
        const { council } = await loadFixture(setup);
        for (const caller of [alice, deployer]) {
          await assertions.revertWithCustomErrorWithArgs(
            (council.write as any)[name](args, { account: caller.account }),
            council,
            "NotOwner",
            [caller.account.address]
          );
        }
      });
    }
  });

  describe("per-module pause", () => {
    it("reverts with InvalidModule when pausing or unpausing the zero address", async () => {
      const { council } = await loadFixture(setup);
      for (const call of [
        () => council.write.pause([zeroAddress], asOwner),
        () => council.write.unpause([zeroAddress], asOwner),
      ]) {
        await assertions.revertWithCustomErrorWithArgs(
          call(),
          council,
          "InvalidModule",
          [zeroAddress]
        );
      }
    });

    it("pauses only the targeted module and emits ModulePaused", async () => {
      const { council } = await loadFixture(setup);
      await assertions.emitWithArgs(
        council.write.pause([moduleA], asOwner),
        council,
        "ModulePaused",
        [moduleA]
      );
      assert.equal(await council.read.modulePaused([moduleA]), true);
      assert.equal(await council.read.isPaused([moduleA]), true);
      assert.equal(await council.read.modulePaused([moduleB]), false);
      assert.equal(await council.read.isPaused([moduleB]), false);
      assert.equal(await council.read.allPaused(), false);
    });

    it("is idempotent when pausing an already paused module", async () => {
      const { council } = await loadFixture(setup);
      await council.write.pause([moduleA], asOwner);
      await assertions.notEmit(
        council.write.pause([moduleA], asOwner),
        council,
        "ModulePaused"
      );
      assert.equal(await council.read.isPaused([moduleA]), true);
    });

    it("unpauses a paused module and emits ModuleUnpaused", async () => {
      const { council } = await loadFixture(setup);
      await council.write.pause([moduleA], asOwner);
      await assertions.emitWithArgs(
        council.write.unpause([moduleA], asOwner),
        council,
        "ModuleUnpaused",
        [moduleA]
      );
      assert.equal(await council.read.modulePaused([moduleA]), false);
      assert.equal(await council.read.isPaused([moduleA]), false);
    });

    it("is idempotent when unpausing an already unpaused module", async () => {
      const { council } = await loadFixture(setup);
      await assertions.notEmit(
        council.write.unpause([moduleA], asOwner),
        council,
        "ModuleUnpaused"
      );
      assert.equal(await council.read.isPaused([moduleA]), false);
    });
  });

  describe("global pause", () => {
    it("pauses all modules and emits AllPaused without touching per-module flags", async () => {
      const { council } = await loadFixture(setup);
      await assertions.emit(
        council.write.pauseAll(asOwner),
        council,
        "AllPaused"
      );
      assert.equal(await council.read.allPaused(), true);
      assert.equal(await council.read.isPaused([moduleA]), true);
      assert.equal(await council.read.isPaused([moduleB]), true);
      assert.equal(await council.read.modulePaused([moduleA]), false);
    });

    it("is idempotent when pausing globally twice", async () => {
      const { council } = await loadFixture(setup);
      await council.write.pauseAll(asOwner);
      await assertions.notEmit(
        council.write.pauseAll(asOwner),
        council,
        "AllPaused"
      );
      assert.equal(await council.read.allPaused(), true);
    });

    it("unpauses all modules and emits AllUnpaused", async () => {
      const { council } = await loadFixture(setup);
      await council.write.pauseAll(asOwner);
      await assertions.emit(
        council.write.unpauseAll(asOwner),
        council,
        "AllUnpaused"
      );
      assert.equal(await council.read.allPaused(), false);
      assert.equal(await council.read.isPaused([moduleA]), false);
      assert.equal(await council.read.isPaused([moduleB]), false);
    });

    it("is idempotent when lifting global pause while already unpaused", async () => {
      const { council } = await loadFixture(setup);
      await assertions.notEmit(
        council.write.unpauseAll(asOwner),
        council,
        "AllUnpaused"
      );
      assert.equal(await council.read.allPaused(), false);
    });
  });

  describe("global and per-module interaction", () => {
    it("keeps individually paused modules paused after unpauseAll", async () => {
      const { council } = await loadFixture(setup);
      await council.write.pause([moduleA], asOwner);
      await council.write.pauseAll(asOwner);
      await council.write.unpauseAll(asOwner);

      assert.equal(await council.read.allPaused(), false);
      assert.equal(await council.read.isPaused([moduleA]), true);
      assert.equal(await council.read.isPaused([moduleB]), false);
    });

    it("keeps modules paused while allPaused is true even after per-module unpause", async () => {
      const { council } = await loadFixture(setup);
      await council.write.pause([moduleA], asOwner);
      await council.write.pauseAll(asOwner);
      await council.write.unpause([moduleA], asOwner);

      assert.equal(await council.read.modulePaused([moduleA]), false);
      assert.equal(await council.read.isPaused([moduleA]), true);

      await council.write.unpauseAll(asOwner);
      assert.equal(await council.read.isPaused([moduleA]), false);
    });
  });
});
