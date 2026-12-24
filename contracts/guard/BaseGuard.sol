// SPDX-License-Identifier: LGPL-3.0-only
// Copyright (c) 2026 Zodiac Labs GmbH
// Zodiac Core Contracts
pragma solidity >=0.8.28;

import {IERC165} from "../interfaces/IERC165.sol";
import {IGuard, IModuleGuard} from "../interfaces/IGuard.sol";

abstract contract BaseGuard is IGuard, IERC165 {
  function supportsInterface(
    bytes4 interfaceId
  ) external pure override returns (bool) {
    return
      interfaceId == type(IGuard).interfaceId || // 0xe6d7a83a
      interfaceId == type(IERC165).interfaceId; // 0x01ffc9a7
  }
}

abstract contract BaseModuleGuard is IModuleGuard, IERC165 {
  function supportsInterface(
    bytes4 interfaceId
  ) external pure override returns (bool) {
    return
      interfaceId == type(IModuleGuard).interfaceId || // 0x58401ed8
      interfaceId == type(IERC165).interfaceId; // 0x01ffc9a7
  }
}
