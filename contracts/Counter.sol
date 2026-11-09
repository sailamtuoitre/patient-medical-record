// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

// Example contract for validating the local development environment.
contract Counter {
    uint256 public count;

    event Incremented(uint256 newCount);

    function increment() external {
        count += 1;
        emit Incremented(count);
    }
}
