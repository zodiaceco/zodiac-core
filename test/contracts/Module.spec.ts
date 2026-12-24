import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import {
  encodeAbiParameters,
  encodeFunctionData,
  parseEther,
  zeroAddress,
  type Address,
} from "viem";

import { startChain } from "../helpers/chain";
import { addr, Operation } from "../helpers/constants";
import { fail, failedError, poke, succeed, succeeded } from "../helpers/calls";
import * as invoke from "../helpers/invoke";

const chain = await startChain();
const { deployContract, getContractAt, loadFixture, assertions, testClient } =
  chain;
const [owner, alice, councilOwner] = chain.walletClients;
const asCouncilOwner = { account: councilOwner.account };

after(() => chain.stop());

async function setup() {
  const avatar = await deployContract("MockAvatar");
  const target = await deployContract("MockAvatar");
  const receiver = await deployContract("Receiver");
  const council = await deployContract("SecurityCouncil", [
    councilOwner.account.address,
  ]);
  const mockCouncil = await deployContract("MockSecurityCouncil");
  const unsupported = await deployContract("MockUnsupportedInterface");
  const guard = await deployContract("MockModuleGuard");
  const module = await deployContract("TestModule", [
    owner.account.address,
    avatar.address,
    target.address,
  ]);
  await testClient.setBalance({
    address: target.address,
    value: parseEther("1"),
  });
  return {
    avatar,
    target,
    receiver,
    council,
    mockCouncil,
    unsupported,
    guard,
    module,
  };
}

describe("Module", () => {
  describe("setAvatar", () => {
    it("reverts when caller is not the owner", async () => {
      const { module } = await loadFixture(setup);
      await assertions.revertWithCustomErrorWithArgs(
        module.write.setAvatar([addr(1)], { account: alice.account }),
        module,
        "OwnableUnauthorizedAccount",
        [alice.account.address]
      );
    });

    it("sets avatar and emits AvatarSet without changing target", async () => {
      const { module, avatar, target } = await loadFixture(setup);
      await assertions.emitWithArgs(
        module.write.setAvatar([addr(1)]),
        module,
        "AvatarSet",
        [avatar.address, addr(1)]
      );
      assert.equal(await module.read.avatar(), addr(1));
      assert.equal(await module.read.target(), target.address);
    });
  });

  describe("setTarget", () => {
    it("reverts when caller is not the owner", async () => {
      const { module } = await loadFixture(setup);
      await assertions.revertWithCustomErrorWithArgs(
        module.write.setTarget([addr(1)], { account: alice.account }),
        module,
        "OwnableUnauthorizedAccount",
        [alice.account.address]
      );
    });

    it("sets target and emits TargetSet without changing avatar", async () => {
      const { module, avatar, target } = await loadFixture(setup);
      await assertions.emitWithArgs(
        module.write.setTarget([addr(1)]),
        module,
        "TargetSet",
        [target.address, addr(1)]
      );
      assert.equal(await module.read.target(), addr(1));
      assert.equal(await module.read.avatar(), avatar.address);
    });
  });

  describe("setSecurityCouncil", () => {
    it("defaults to the zero address and reports not paused", async () => {
      const { module } = await loadFixture(setup);
      assert.equal(await module.read.securityCouncil(), zeroAddress);
      assert.equal(await module.read.isPaused(), false);
    });

    it("reverts when caller is not the owner, including the council's owner", async () => {
      const { module, council } = await loadFixture(setup);
      for (const caller of [alice, councilOwner]) {
        await assertions.revertWithCustomErrorWithArgs(
          module.write.setSecurityCouncil([council.address], {
            account: caller.account,
          }),
          module,
          "OwnableUnauthorizedAccount",
          [caller.account.address]
        );
      }
    });

    type Fixture = Awaited<ReturnType<typeof setup>>;

    for (const [label, councilOf] of [
      ["council has no code", () => addr(9)],
      ["council lacks supportsInterface", (f: Fixture) => f.receiver.address],
    ] as [string, (f: Fixture) => Address][]) {
      it(`reverts when ${label}, without reason`, async () => {
        const f = await loadFixture(setup);
        await assertions.revertWithoutReason(
          f.module.write.setSecurityCouncil([councilOf(f)])
        );
        assert.equal(await f.module.read.securityCouncil(), zeroAddress);
      });
    }

    for (const [label, councilOf] of [
      ["council supports no interface", (f: Fixture) => f.unsupported.address],
      [
        "council supports only another interface",
        (f: Fixture) => f.guard.address,
      ],
    ] as [string, (f: Fixture) => Address][]) {
      it(`reverts with InvalidSecurityCouncil when ${label}`, async () => {
        const f = await loadFixture(setup);
        await assertions.revertWithCustomErrorWithArgs(
          f.module.write.setSecurityCouncil([councilOf(f)]),
          f.module,
          "InvalidSecurityCouncil",
          [councilOf(f)]
        );
        assert.equal(await f.module.read.securityCouncil(), zeroAddress);
      });
    }

    it("sets the security council and emits SecurityCouncilSet without changing avatar or target", async () => {
      const { module, council, avatar, target } = await loadFixture(setup);
      await assertions.emitWithArgs(
        module.write.setSecurityCouncil([council.address]),
        module,
        "SecurityCouncilSet",
        [zeroAddress, council.address]
      );
      assert.equal(await module.read.securityCouncil(), council.address);
      assert.equal(await module.read.avatar(), avatar.address);
      assert.equal(await module.read.target(), target.address);
    });

    it("accepts a council that currently has the module paused", async () => {
      const { module, mockCouncil } = await loadFixture(setup);
      await mockCouncil.write.setMode([1]);
      await assertions.emitWithArgs(
        module.write.setSecurityCouncil([mockCouncil.address]),
        module,
        "SecurityCouncilSet",
        [zeroAddress, mockCouncil.address]
      );
      assert.equal(await module.read.isPaused(), true);
    });

    it("allows replacing or clearing the security council while paused or broken", async () => {
      const { module, council, mockCouncil } = await loadFixture(setup);
      await module.write.setSecurityCouncil([mockCouncil.address]);
      await mockCouncil.write.setMode([2]); // Mode.Revert

      await assertions.emitWithArgs(
        module.write.setSecurityCouncil([council.address]),
        module,
        "SecurityCouncilSet",
        [mockCouncil.address, council.address]
      );
      await council.write.pause([module.address], asCouncilOwner);
      assert.equal(await module.read.isPaused(), true);

      await assertions.emitWithArgs(
        module.write.setSecurityCouncil([zeroAddress]),
        module,
        "SecurityCouncilSet",
        [council.address, zeroAddress]
      );
      assert.equal(await module.read.securityCouncil(), zeroAddress);
      assert.equal(await module.read.isPaused(), false);
    });
  });

  describe("isPaused", () => {
    it("reflects per-module pause, global pause, unpause, and opt-out", async () => {
      const { module, council } = await loadFixture(setup);
      await module.write.setSecurityCouncil([council.address]);
      assert.equal(await module.read.isPaused(), false);

      await council.write.pause([addr(99)], asCouncilOwner);
      assert.equal(await module.read.isPaused(), false);

      await council.write.pause([module.address], asCouncilOwner);
      assert.equal(await module.read.isPaused(), true);

      await council.write.unpause([module.address], asCouncilOwner);
      assert.equal(await module.read.isPaused(), false);

      await council.write.pauseAll(asCouncilOwner);
      assert.equal(await module.read.isPaused(), true);

      await module.write.setSecurityCouncil([zeroAddress]);
      assert.equal(await module.read.isPaused(), false);
    });
  });

  for (const variant of [
    {
      name: "exec",
      method: "executeTransaction",
      call: "execTransactionFromModule",
      event: "ExecTransactionFromModule",
    },
    {
      name: "execAndReturnData",
      method: "executeTransactionReturnData",
      call: "execTransactionFromModuleReturnData",
      event: "ExecTransactionFromModuleReturnData",
    },
  ] as const) {
    const returnsData = variant.name === "execAndReturnData";

    describe(variant.name, () => {
      type Fixture = Awaited<ReturnType<typeof setup>>;
      const write = (m: Fixture["module"], args: readonly unknown[]) =>
        invoke.write(m, variant.method, args);
      const simulate = (m: Fixture["module"], args: readonly unknown[]) =>
        invoke.simulate(m, variant.method, args);

      it(`calls ${variant.call} on target, not avatar`, async () => {
        const { module, avatar, target, receiver } = await loadFixture(setup);
        const tx = write(module, [
          receiver.address,
          0n,
          succeed(),
          Operation.Call,
        ]);
        const events = await assertions.events(tx, [avatar, target]);
        assert.deepEqual(
          events.map(({ address, eventName }) => [address, eventName]),
          [[target.address, variant.event]]
        );
        assert.equal(events[0].args.sender, module.address);
      });

      for (const operation of [Operation.Call, Operation.DelegateCall]) {
        it(`forwards to, value, data and operation (${Operation[operation]})`, async () => {
          const { module, target, receiver } = await loadFixture(setup);
          const data = succeed("0x1234");
          await assertions.emitWithArgs(
            write(module, [receiver.address, 7n, data, operation]),
            target,
            variant.event,
            [module.address, receiver.address, 7n, data, operation]
          );
        });
      }

      if (!returnsData) {
        for (const success of [true, false]) {
          it(`returns the target's success flag (${success})`, async () => {
            const { module, receiver } = await loadFixture(setup);
            const data = success ? succeed() : fail();
            assert.equal(
              await simulate(module, [
                receiver.address,
                0n,
                data,
                Operation.Call,
              ]),
              success
            );
          });
        }
      } else {
        for (const success of [true, false]) {
          it(`returns the target's success flag and return data (${success ? "success" : "failure"})`, async () => {
            const { module, receiver } = await loadFixture(setup);
            const data = success ? succeed() : fail();
            assert.deepEqual(
              await simulate(module, [
                receiver.address,
                0n,
                data,
                Operation.Call,
              ]),
              [success, success ? succeeded() : failedError()]
            );
          });
        }
      }

      it("bubbles the revert when the target reverts", async () => {
        const { module, target, receiver } = await loadFixture(setup);
        await target.write.setReverts([true]);
        await assertions.revertWithCustomError(
          write(module, [receiver.address, 0n, succeed(), Operation.Call]),
          target,
          "AvatarReverted"
        );
      });

      it("executes when not opted in, even if a council has paused its address", async () => {
        const { module, council, target, receiver } = await loadFixture(setup);
        await council.write.pause([module.address], asCouncilOwner);
        await council.write.pauseAll(asCouncilOwner);
        await assertions.emit(
          write(module, [receiver.address, 0n, succeed(), Operation.Call]),
          target,
          variant.event
        );
      });

      it("executes when opted in and unpaused (even when another module is paused)", async () => {
        const { module, council, target, receiver } = await loadFixture(setup);
        await module.write.setSecurityCouncil([council.address]);
        await council.write.pause([addr(99)], asCouncilOwner);
        await assertions.emit(
          write(module, [receiver.address, 0n, succeed(), Operation.Call]),
          target,
          variant.event
        );
      });

      it("reverts with ModulePaused(module) when paused individually, and resumes after unpause", async () => {
        const { module, council, target, receiver } = await loadFixture(setup);
        await module.write.setSecurityCouncil([council.address]);
        await council.write.pause([module.address], asCouncilOwner);

        await assertions.revertWithCustomErrorWithArgs(
          write(module, [receiver.address, 0n, succeed(), Operation.Call]),
          module,
          "ModulePaused",
          [module.address]
        );

        // Owner admin actions remain available while paused.
        await module.write.setAvatar([addr(42)]);
        assert.equal(await module.read.avatar(), addr(42));

        await council.write.unpause([module.address], asCouncilOwner);
        await assertions.emit(
          write(module, [receiver.address, 0n, succeed(), Operation.Call]),
          target,
          variant.event
        );
      });

      it("reverts with ModulePaused(module) when globally paused, and resumes on opt-out or unpauseAll", async () => {
        const { module, council, target, receiver } = await loadFixture(setup);
        await module.write.setSecurityCouncil([council.address]);
        await council.write.pauseAll(asCouncilOwner);

        await assertions.revertWithCustomErrorWithArgs(
          write(module, [receiver.address, 0n, succeed(), Operation.Call]),
          module,
          "ModulePaused",
          [module.address]
        );

        await module.write.setSecurityCouncil([zeroAddress]);
        await assertions.emit(
          write(module, [receiver.address, 0n, succeed(), Operation.Call]),
          target,
          variant.event
        );

        // Opting back in to a still-paused council pauses execution again.
        await module.write.setSecurityCouncil([council.address]);
        await assertions.revertWithCustomErrorWithArgs(
          write(module, [receiver.address, 0n, succeed(), Operation.Call]),
          module,
          "ModulePaused",
          [module.address]
        );

        await council.write.unpauseAll(asCouncilOwner);
        await assertions.emit(
          write(module, [receiver.address, 0n, succeed(), Operation.Call]),
          target,
          variant.event
        );
      });

      it("fails closed when the configured security council reverts, writes state, answers malformed data, or loses code", async () => {
        const { module, mockCouncil, receiver, target } =
          await loadFixture(setup);
        await module.write.setSecurityCouncil([mockCouncil.address]);

        await mockCouncil.write.setMode([2]); // Mode.Revert
        await assertions.revertWithCustomError(
          write(module, [receiver.address, 0n, succeed(), Operation.Call]),
          mockCouncil,
          "CouncilReverted"
        );

        await mockCouncil.write.setMode([3]); // Mode.WriteState
        await assertions.revert(
          write(module, [receiver.address, 0n, succeed(), Operation.Call])
        );
        assert.equal(await mockCouncil.read.writes(), 0n);

        // Mode.Short, Mode.Empty, Mode.InvalidBool: not a well-formed bool.
        for (const mode of [4, 5, 6]) {
          await mockCouncil.write.setMode([mode]);
          await assertions.revertWithoutReason(
            write(module, [receiver.address, 0n, succeed(), Operation.Call])
          );
        }

        await testClient.setCode({
          address: mockCouncil.address,
          bytecode: "0x",
        });
        await assertions.revertWithoutReason(
          write(module, [receiver.address, 0n, succeed(), Operation.Call])
        );

        // Owner can still opt out to recover.
        await module.write.setSecurityCouncil([zeroAddress]);
        await assertions.emit(
          write(module, [receiver.address, 0n, succeed(), Operation.Call]),
          target,
          variant.event
        );
      });
    });
  }

  it("isolates council pointers and module addresses across minimal proxies", async () => {
    const { module, council, avatar, target, receiver } =
      await loadFixture(setup);
    const factory = await deployContract("ModuleProxyFactory");
    const initializer = encodeFunctionData({
      abi: module.abi,
      functionName: "setUp",
      args: [
        encodeAbiParameters(
          [{ type: "address" }, { type: "address" }, { type: "address" }],
          [owner.account.address, avatar.address, target.address]
        ),
      ],
    });
    async function deployProxy(salt: bigint) {
      const args = [module.address, initializer, salt] as const;
      const { result } = await factory.simulate.deployModule(args);
      await factory.write.deployModule(args);
      return getContractAt("TestModule", result);
    }

    const first = await deployProxy(1n);
    const second = await deployProxy(2n);
    await first.write.setSecurityCouncil([council.address]);
    assert.equal(await second.read.securityCouncil(), zeroAddress);
    assert.equal(await module.read.securityCouncil(), zeroAddress);

    await second.write.setSecurityCouncil([council.address]);
    await council.write.pause([first.address], asCouncilOwner);
    const tx = [receiver.address, 0n, poke(), Operation.Call] as const;

    for (const method of [
      "executeTransaction",
      "executeTransactionReturnData",
    ] as const) {
      await assertions.revertWithCustomErrorWithArgs(
        first.write[method](tx),
        first,
        "ModulePaused",
        [first.address]
      );
      await second.write[method](tx);
    }

    await council.write.pauseAll(asCouncilOwner);
    await assertions.revertWithCustomErrorWithArgs(
      second.write.executeTransaction(tx),
      second,
      "ModulePaused",
      [second.address]
    );
    await first.write.setSecurityCouncil([zeroAddress]);
    await first.write.executeTransaction(tx);
    assert.equal(await receiver.read.pokes(), 3n);
  });
});
