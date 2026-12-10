// SPDX-License-Identifier: LGPL-3.0-only
// Copyright (c) 2026 Zodiac Labs GmbH
// Zodiac Core Contracts
pragma solidity >=0.8.28 <0.9.0;

/// @title ISecurityCouncil - Pause status source for opted-in Zodiac modules.
interface ISecurityCouncil {
  /// @dev Returns whether execution is currently paused for `module`.
  /// @notice Opted-in modules query this with their own address before executing.
  /// @param module Address of the module being queried.
  /// @return True if execution on `module` is paused.
  function isPaused(address module) external view returns (bool);
}
