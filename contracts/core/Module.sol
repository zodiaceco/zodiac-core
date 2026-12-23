// SPDX-License-Identifier: LGPL-3.0-only
// Copyright (c) 2026 Zodiac Labs GmbH
// Zodiac Core Contracts
pragma solidity >=0.8.28;

import {FactoryFriendly} from "../factory/FactoryFriendly.sol";
import {Ownable} from "../factory/Ownable.sol";
import {Operation} from "./Operation.sol";
import {IAvatar} from "../interfaces/IAvatar.sol";
import {IERC165} from "../interfaces/IERC165.sol";
import {ISecurityCouncil} from "../interfaces/ISecurityCouncil.sol";

/// @title Module Interface - A contract that can pass messages to a Module Manager contract if enabled by that contract.
abstract contract Module is FactoryFriendly, Ownable {
  /// @dev Address that will ultimately execute function calls.
  address public avatar;
  /// @dev Address that this module will pass transactions to.
  address public target;
  /// @dev Security council that can pause execution, or `address(0)` if opted out.
  address public securityCouncil;

  /// @dev Emitted each time the avatar is set.
  event AvatarSet(address indexed previousAvatar, address indexed newAvatar);
  /// @dev Emitted each time the Target is set.
  event TargetSet(address indexed previousTarget, address indexed newTarget);
  /// @dev Emitted each time the security council is set.
  event SecurityCouncilSet(
    address indexed prevCouncil,
    address indexed nextCouncil
  );

  /// @dev Execution on `module` is paused by its security council.
  error ModulePaused(address module);
  /// @dev `securityCouncil` does not implement `ISecurityCouncil` (ERC-165).
  error InvalidSecurityCouncil(address securityCouncil);

  /// @dev Reverts with `ModulePaused` while paused. Apply to concrete execution entrypoints.
  modifier whenNotPaused() {
    if (isPaused()) revert ModulePaused(address(this));
    _;
  }

  /// @dev Sets the avatar to a new avatar (`newAvatar`).
  /// @notice Can only be called by the current owner.
  function setAvatar(address _avatar) public onlyOwner {
    address previousAvatar = avatar;
    avatar = _avatar;
    emit AvatarSet(previousAvatar, _avatar);
  }

  /// @dev Sets the target to a new target (`newTarget`).
  /// @notice Can only be called by the current owner.
  function setTarget(address _target) public onlyOwner {
    address previousTarget = target;
    target = _target;
    emit TargetSet(previousTarget, _target);
  }

  /// @dev Sets the security council, or `address(0)` to opt out (always allowed, even while paused).
  ///      Non-zero councils must report `ISecurityCouncil` support via ERC-165.
  /// @notice Can only be called by the current owner.
  function setSecurityCouncil(address _securityCouncil) public onlyOwner {
    if (_securityCouncil != address(0)) {
      if (
        !IERC165(_securityCouncil).supportsInterface(
          type(ISecurityCouncil).interfaceId
        )
      ) revert InvalidSecurityCouncil(_securityCouncil);
    }
    address prevCouncil = securityCouncil;
    securityCouncil = _securityCouncil;
    emit SecurityCouncilSet(prevCouncil, _securityCouncil);
  }

  /// @dev Returns whether this module is paused. Reverts if the council reverts.
  function isPaused() public view returns (bool) {
    address council = securityCouncil;
    return
      council != address(0) &&
      ISecurityCouncil(council).isPaused(address(this));
  }

  /// @dev Passes a transaction to be executed by the avatar.
  /// @notice Can only be called by this contract.
  /// @param to Destination address of module transaction.
  /// @param value Ether value of module transaction.
  /// @param data Data payload of module transaction.
  /// @param operation Operation type of module transaction: 0 == call, 1 == delegate call.
  function exec(
    address to,
    uint256 value,
    bytes memory data,
    Operation operation
  ) internal virtual returns (bool success) {
    return
      IAvatar(target).execTransactionFromModule(to, value, data, operation);
  }

  /// @dev Passes a transaction to be executed by the target and returns data.
  /// @notice Can only be called by this contract.
  /// @param to Destination address of module transaction.
  /// @param value Ether value of module transaction.
  /// @param data Data payload of module transaction.
  /// @param operation Operation type of module transaction: 0 == call, 1 == delegate call.
  function execAndReturnData(
    address to,
    uint256 value,
    bytes memory data,
    Operation operation
  ) internal virtual returns (bool success, bytes memory returnData) {
    return
      IAvatar(target).execTransactionFromModuleReturnData(
        to,
        value,
        data,
        operation
      );
  }
}
