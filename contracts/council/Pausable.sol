// SPDX-License-Identifier: LGPL-3.0-only
// Copyright (c) 2026 Zodiac Labs GmbH
// Zodiac Core Contracts
pragma solidity >=0.8.28 <0.9.0;

import {Ownable} from "../factory/Ownable.sol";
import {IERC165} from "../interfaces/IERC165.sol";
import {ISecurityCouncil} from "../interfaces/ISecurityCouncil.sol";

/// @title Pausable - Opt-in emergency pause for modules, backed by an `ISecurityCouncil`.
abstract contract Pausable is Ownable {
  /// @dev Security council that can pause execution, or `address(0)` if opted out.
  address public securityCouncil;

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
    _requireNotPaused();
    _;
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

  /// @dev Returns whether this module is paused; reverts (fails closed) if the council reverts.
  function isPaused() public view returns (bool) {
    address council = securityCouncil;
    return
      council != address(0) &&
      ISecurityCouncil(council).isPaused(address(this));
  }

  /// @dev Reverts with `ModulePaused` when paused; fails closed if the council reverts.
  function _requireNotPaused() internal view {
    if (isPaused()) revert ModulePaused(address(this));
  }
}
