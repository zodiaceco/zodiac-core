// SPDX-License-Identifier: LGPL-3.0-only
pragma solidity >=0.8.28;

import {GuardableModifier} from "../core/GuardableModifier.sol";
import {GuardableModule} from "../core/GuardableModule.sol";
import {Modifier} from "../core/Modifier.sol";
import {Module} from "../core/Module.sol";
import {Operation} from "../core/Operation.sol";

/// @dev Concrete Module for tests. `setUp` takes `(owner, avatar, target)`.
contract TestModule is Module {
  constructor(address _owner, address _avatar, address _target) {
    setUp(abi.encode(_owner, _avatar, _target));
  }

  function setUp(bytes memory initializeParams) public override initializer {
    (address _owner, address _avatar, address _target) = abi.decode(
      initializeParams,
      (address, address, address)
    );
    _transferOwnership(_owner);
    avatar = _avatar;
    target = _target;
  }

  function executeTransaction(
    address to,
    uint256 value,
    bytes memory data,
    Operation operation
  ) external whenNotPaused returns (bool) {
    return exec(to, value, data, operation);
  }

  function executeTransactionReturnData(
    address to,
    uint256 value,
    bytes memory data,
    Operation operation
  ) external whenNotPaused returns (bool, bytes memory) {
    return execAndReturnData(to, value, data, operation);
  }
}

/// @dev Same surface as TestModule. GuardableModule's `exec` is not virtual,
///      so it cannot share that base.
contract TestGuardableModule is GuardableModule {
  constructor(address _owner, address _avatar, address _target) {
    setUp(abi.encode(_owner, _avatar, _target));
  }

  function setUp(bytes memory initializeParams) public override initializer {
    (address _owner, address _avatar, address _target) = abi.decode(
      initializeParams,
      (address, address, address)
    );
    _transferOwnership(_owner);
    avatar = _avatar;
    target = _target;
  }

  function executeTransaction(
    address to,
    uint256 value,
    bytes memory data,
    Operation operation
  ) external whenNotPaused returns (bool) {
    return exec(to, value, data, operation);
  }

  function executeTransactionReturnData(
    address to,
    uint256 value,
    bytes memory data,
    Operation operation
  ) external whenNotPaused returns (bool, bytes memory) {
    return execAndReturnData(to, value, data, operation);
  }
}

/// @dev Concrete Modifier for tests. `setUp` takes `(owner, avatar, target)`.
contract TestModifier is Modifier {
  constructor(address _owner, address _avatar, address _target) {
    setUp(abi.encode(_owner, _avatar, _target));
  }

  function setUp(bytes memory initializeParams) public override initializer {
    (address _owner, address _avatar, address _target) = abi.decode(
      initializeParams,
      (address, address, address)
    );
    setupModules();
    _transferOwnership(_owner);
    avatar = _avatar;
    target = _target;
  }

  function attemptToSetupModules() external {
    setupModules();
  }

  function execTransactionFromModule(
    address to,
    uint256 value,
    bytes calldata data,
    Operation operation
  ) public override moduleOnly returns (bool) {
    return exec(to, value, data, operation);
  }

  function execTransactionFromModuleReturnData(
    address to,
    uint256 value,
    bytes calldata data,
    Operation operation
  ) public override moduleOnly returns (bool, bytes memory) {
    return execAndReturnData(to, value, data, operation);
  }

  /// @dev Reaches `exec` without `moduleOnly`, using `whenNotPaused` directly
  ///      as an entry point that executes an already queued transaction does.
  function execWithoutModuleOnly(
    address to,
    uint256 value,
    bytes calldata data,
    Operation operation
  ) external whenNotPaused returns (bool) {
    return exec(to, value, data, operation);
  }

  /// @dev As `execWithoutModuleOnly`, for `execAndReturnData`.
  function execAndReturnDataWithoutModuleOnly(
    address to,
    uint256 value,
    bytes calldata data,
    Operation operation
  ) external whenNotPaused returns (bool, bytes memory) {
    return execAndReturnData(to, value, data, operation);
  }

  function moduleOnlyNoop() public moduleOnly {}

  function moduleOnlyNestedInModuleOnly() external moduleOnly {
    moduleOnlyNoop();
  }
}

contract TestGuardableModifier is TestModifier, GuardableModifier {
  constructor(
    address _owner,
    address _avatar,
    address _target
  ) TestModifier(_owner, _avatar, _target) {}

  function exec(
    address to,
    uint256 value,
    bytes memory data,
    Operation operation
  ) internal override(Module, GuardableModifier) returns (bool) {
    return GuardableModifier.exec(to, value, data, operation);
  }

  function execAndReturnData(
    address to,
    uint256 value,
    bytes memory data,
    Operation operation
  ) internal override(Module, GuardableModifier) returns (bool, bytes memory) {
    return GuardableModifier.execAndReturnData(to, value, data, operation);
  }
}
