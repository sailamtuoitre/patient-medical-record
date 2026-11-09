// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title HelloSolidity - Practice variables, constructors, events, and functions
contract HelloSolidity {
    string public message;

    event MessageUpdated(string newMessage, address updatedBy);

    constructor(string memory initialMessage) {
        message = initialMessage;
    }

    function updateMessage(string memory newMessage) public {
        message = newMessage;
        emit MessageUpdated(newMessage, msg.sender);
    }
}

