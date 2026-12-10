// SPDX-License-Identifier: LGPL-3.0-only
// Copyright (c) 2026 Zodiac Labs GmbH
// Zodiac Core Contracts
pragma solidity >=0.8.28 <0.9.0;

import {IERC165} from "../interfaces/IERC165.sol";
import {ISecurityCouncil} from "../interfaces/ISecurityCouncil.sol";

/// @title SecurityCouncil - Shared emergency pause registry for opted-in Zodiac modules.
contract SecurityCouncil is ISecurityCouncil, IERC165 {
  /// @dev Immutable owner authorized to pause and unpause.
  address public immutable owner;
  /// @dev Global pause flag; overrides `modulePaused` while true.
  bool public allPaused;
  /// @dev Per-module pause flags; preserved across `pauseAll` / `unpauseAll`.
  mapping(address => bool) public modulePaused;

  /// @dev Emitted when `modulePaused[module]` transitions from false to true.
  event ModulePaused(address indexed module);
  /// @dev Emitted when `modulePaused[module]` transitions from true to false; `module` stays paused while `allPaused` is true.
  event ModuleUnpaused(address indexed module);
  /// @dev Emitted when `allPaused` transitions from false to true, pausing every opted-in module.
  event AllPaused();
  /// @dev Emitted when `allPaused` transitions from true to false; individually paused modules remain paused.
  event AllUnpaused();
  /// @dev `module` is the zero address.
  error InvalidModule(address module);
  /// @dev Constructor `_owner` is the zero address.
  error InvalidOwner(address owner);
  /// @dev `sender` is not `owner`.
  error NotOwner(address sender);

  modifier onlyOwner() {
    if (msg.sender != owner) revert NotOwner(msg.sender);
    _;
  }

  constructor(address _owner) {
    if (_owner == address(0)) revert InvalidOwner(_owner);
    owner = _owner;
  }

  /// @inheritdoc ISecurityCouncil
  function isPaused(address module) external view override returns (bool) {
    return allPaused || modulePaused[module];
  }

  /// @notice Pauses `module` individually.
  function pause(address module) external onlyOwner {
    if (module == address(0)) revert InvalidModule(module);
    if (!modulePaused[module]) {
      modulePaused[module] = true;
      emit ModulePaused(module);
    }
  }

  /// @notice Clears `module`'s individual pause. `module` stays paused while `allPaused` is true.
  function unpause(address module) external onlyOwner {
    if (module == address(0)) revert InvalidModule(module);
    if (modulePaused[module]) {
      modulePaused[module] = false;
      emit ModuleUnpaused(module);
    }
  }

  /// @notice Pauses all opted-in modules.
  function pauseAll() external onlyOwner {
    if (!allPaused) {
      allPaused = true;
      emit AllPaused();
    }
  }

  /// @notice Clears the global pause. Individually paused modules stay paused.
  function unpauseAll() external onlyOwner {
    if (allPaused) {
      allPaused = false;
      emit AllUnpaused();
    }
  }

  /// @inheritdoc IERC165
  function supportsInterface(
    bytes4 interfaceId
  ) external pure override returns (bool) {
    return
      interfaceId == type(ISecurityCouncil).interfaceId || // 0x5b14f183
      interfaceId == type(IERC165).interfaceId; // 0x01ffc9a7
  }
}
