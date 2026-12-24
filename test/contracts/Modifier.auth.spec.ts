import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import {
  encodeErrorResult,
  encodeFunctionData,
  parseEther,
  zeroAddress,
} from "viem";

import { startChain } from "../helpers/chain";
import { Operation, SENTINEL } from "../helpers/constants";
import { fail, failedError, poke, succeed, succeeded } from "../helpers/calls";
import * as invoke from "../helpers/invoke";

const chain = await startChain();
const { deployContract, loadFixture, assertions, testClient } = chain;
const [owner, alice, bob, charlie, councilOwner] = chain.walletClients;
const asCouncilOwner = { account: councilOwner.account };

after(() => chain.stop());

async function setup() {
  const avatar = await deployContract("MockAvatar");
  const receiver = await deployContract("Receiver");
  const multicall = await deployContract("Multicall");
  const council = await deployContract("SecurityCouncil", [
    councilOwner.account.address,
  ]);
  const modifier = await deployContract("TestModifier", [
    owner.account.address,
    avatar.address,
    avatar.address,
  ]);
  for (const module of [
    alice.account.address,
    bob.account.address,
    multicall.address,
  ]) {
    await modifier.write.enableModule([module]);
  }
  await testClient.setBalance({
    address: avatar.address,
    value: parseEther("1"),
  });
  const tx = {
    to: receiver.address,
    value: 0n,
    data: poke(),
    operation: Operation.Call,
  };
  return { avatar, receiver, multicall, council, modifier, tx };
}

type Fixture = Awaited<ReturnType<typeof setup>>;
type Tx = Fixture["tx"];

const args = ({ to, value, data, operation }: Tx) =>
  [to, value, data, operation] as const;

const encodeCall = (f: Fixture) =>
  encodeFunctionData({
    abi: f.modifier.abi,
    functionName: "execTransactionFromModule",
    args: args(f.tx),
  });

describe("Modifier — authorization", () => {
  describe("moduleOnly", () => {
    const unauthorizedCallers: [
      string,
      (f: Fixture) => Promise<typeof alice>,
    ][] = [
      ["non-module", async () => charlie],
      [
        "disabled module",
        async (f) => {
          // alice sits right after bob in the list.
          await f.modifier.write.disableModule([
            bob.account.address,
            alice.account.address,
          ]);
          return alice;
        },
      ],
    ];
    for (const [label, prepare] of unauthorizedCallers) {
      it(`reverts with NotAuthorized(caller) for ${label}`, async () => {
        const f = await loadFixture(setup);
        const caller = await prepare(f);
        await assertions.revertWithCustomErrorWithArgs(
          f.modifier.write.execTransactionFromModule(args(f.tx), {
            account: caller.account,
          }),
          f.modifier,
          "NotAuthorized",
          [caller.account.address]
        );
      });
    }

    it("reverts with NotAuthorized(caller) for SENTINEL_MODULES", async () => {
      const f = await loadFixture(setup);
      // The sentinel's list entry is non-zero, as an enabled module's is.
      await assertions.revertWithCustomErrorWithArgs(
        f.modifier.simulate.execTransactionFromModule(args(f.tx), {
          account: SENTINEL,
        }),
        f.modifier,
        "NotAuthorized",
        [SENTINEL]
      );
    });

    it("executes for an enabled module", async () => {
      const f = await loadFixture(setup);
      await f.modifier.write.execTransactionFromModule(args(f.tx), {
        account: alice.account,
      });
      assert.equal(await f.receiver.read.pokes(), 1n);
    });

    it("allows an enabled contract to call twice in one transaction", async () => {
      const f = await loadFixture(setup);
      const call = { target: f.modifier.address, data: encodeCall(f) };
      await f.multicall.write.multicall([[call, call]], {
        account: charlie.account,
      });
      assert.equal(await f.receiver.read.pokes(), 2n);
    });

    it("rejects a disabled contract even when an enabled module calls it", async () => {
      const f = await loadFixture(setup);
      await f.modifier.write.disableModule([SENTINEL, f.multicall.address]);
      const call = { target: f.modifier.address, data: encodeCall(f) };
      await assertions.revertWithCustomErrorWithArgs(
        f.multicall.write.multicall([[call]], { account: alice.account }),
        f.modifier,
        "NotAuthorized",
        [f.multicall.address]
      );
    });

    it("reverts with ReentrantCall when nested inside moduleOnly", async () => {
      const f = await loadFixture(setup);
      await assertions.revertWithCustomError(
        f.modifier.write.moduleOnlyNestedInModuleOnly({
          account: alice.account,
        }),
        f.modifier,
        "ReentrantCall"
      );
    });

    it("reverts with ReentrantCall when a module re-enters during execution", async () => {
      const f = await loadFixture(setup);
      // The avatar is an enabled module too, so only re-entrance stops it.
      await f.modifier.write.enableModule([f.avatar.address]);
      const { result } =
        await f.modifier.simulate.execTransactionFromModuleReturnData(
          [f.modifier.address, 0n, encodeCall(f), Operation.Call],
          { account: alice.account }
        );
      assert.deepEqual(result, [
        false,
        encodeErrorResult({
          abi: f.modifier.abi,
          errorName: "ReentrantCall",
        }),
      ]);
    });

    it("reverts with ModulePaused(modifier) when paused by the security council", async () => {
      const f = await loadFixture(setup);
      await f.modifier.write.setSecurityCouncil([f.council.address]);
      await f.council.write.pause([f.modifier.address], asCouncilOwner);

      // Even a moduleOnly function that executes no transaction is paused.
      await assertions.revertWithCustomErrorWithArgs(
        f.modifier.write.moduleOnlyNoop({
          account: alice.account,
        }),
        f.modifier,
        "ModulePaused",
        [f.modifier.address]
      );
      await assertions.revertWithCustomErrorWithArgs(
        f.modifier.write.execTransactionFromModule(args(f.tx), {
          account: alice.account,
        }),
        f.modifier,
        "ModulePaused",
        [f.modifier.address]
      );

      // The owner can still opt out while paused.
      await f.modifier.write.setSecurityCouncil([zeroAddress]);
      await f.modifier.write.execTransactionFromModule(args(f.tx), {
        account: alice.account,
      });
      assert.equal(await f.receiver.read.pokes(), 1n);
    });
  });

  describe("execution", () => {
    for (const variant of [
      { name: "execTransactionFromModule", returnsData: false },
      { name: "execTransactionFromModuleReturnData", returnsData: true },
    ] as const) {
      const event = variant.returnsData
        ? "ExecTransactionFromModuleReturnData"
        : "ExecTransactionFromModule";
      const write = (f: Fixture, tx: Tx) =>
        invoke.write(f.modifier, variant.name, args(tx), {
          account: alice.account,
        });
      const simulate = (f: Fixture, tx: Tx) =>
        invoke.simulate(f.modifier, variant.name, args(tx), {
          account: alice.account,
        });

      describe(variant.name, () => {
        for (const operation of [Operation.Call, Operation.DelegateCall]) {
          it(`forwards to, value, data and operation to the target (${Operation[operation]})`, async () => {
            const f = await loadFixture(setup);
            const tx = {
              ...f.tx,
              value: 7n,
              data: succeed("0x1234"),
              operation,
            };
            await assertions.emitWithArgs(write(f, tx), f.avatar, event, [
              f.modifier.address,
              tx.to,
              tx.value,
              tx.data,
              tx.operation,
            ]);
          });
        }

        for (const success of [true, false]) {
          it(`returns the success flag (${success})`, async () => {
            const f = await loadFixture(setup);
            const tx = { ...f.tx, data: success ? succeed() : fail() };
            const result = await simulate(f, tx);
            assert.equal(variant.returnsData ? result[0] : result, success);
          });
        }

        if (variant.returnsData) {
          it("returns the inner call's return data", async () => {
            const f = await loadFixture(setup);
            assert.deepEqual(await simulate(f, { ...f.tx, data: succeed() }), [
              true,
              succeeded(),
            ]);
            assert.deepEqual(await simulate(f, { ...f.tx, data: fail() }), [
              false,
              failedError(),
            ]);
          });
        }
      });
    }
  });
});
