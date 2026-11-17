// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice Metadata and consent only. File custody is enforced by the access service.
contract MedicalRecordRegistry {
    enum ProviderKind { None, Doctor, Hospital }
    enum AccessReason { UnknownRecord, OwnerAllowed, UnregisteredProvider, DisabledProvider, MissingGrant, GrantedProvider }
    struct Record { address owner; bytes32 ciphertextHash; string cid; }
    struct Provider { ProviderKind kind; bool active; }

    address public immutable administrator;
    uint256 public nextRecordId = 1;
    uint256 public nextRequestId = 1;
    mapping(uint256 => Record) private records;
    mapping(address => Provider) private providers;
    mapping(uint256 => mapping(address => bool)) private explicitGrants;

    error NotAdministrator(address caller);
    error ZeroAddress();
    error InvalidProviderKind(ProviderKind kind);
    error ProviderAlreadyRegistered(address provider);
    error UnknownProvider(address provider);
    error UnchangedProviderStatus(address provider, bool active);
    error InvalidHash();
    error InvalidCIDLength(uint256 length);
    error UnknownRecord(uint256 recordId);
    error NotRecordOwner(uint256 recordId, address caller);
    error InactiveProvider(address provider);
    error GrantAlreadyExists(uint256 recordId, address provider);
    error GrantDoesNotExist(uint256 recordId, address provider);

    event RegistryInitialized(address indexed administrator);
    event ProviderRegistered(address indexed provider, ProviderKind kind);
    event ProviderStatusChanged(address indexed provider, bool active);
    event RecordAdded(uint256 indexed recordId, address indexed owner, bytes32 ciphertextHash, string cid);
    event AccessGranted(uint256 indexed recordId, address indexed provider);
    event AccessRevoked(uint256 indexed recordId, address indexed provider);
    event AccessRequested(uint256 indexed requestId, uint256 indexed recordId, address indexed requester, bool allowed, AccessReason reason);

    /// @notice Runs once at deployment; the deploying wallet becomes permanent administrator.
    constructor() {
        administrator = msg.sender;
        emit RegistryInitialized(msg.sender);
    }

    // Runs before the protected function. `_` continues into its body after this check.
    modifier onlyAdministrator() {
        if (msg.sender != administrator) revert NotAdministrator(msg.sender);
        _;
    }

    /// @notice Enroll a doctor (1) or hospital (2), initially active. Only the administrator may enroll.
    /// @dev Enrollment fixes the provider kind; it does not grant access to any patient's records.
    /// Out-of-range enum values are rejected by Solidity's ABI decoder before this body runs.
    function registerProvider(address wallet, ProviderKind kind) external onlyAdministrator {
        if (wallet == address(0)) revert ZeroAddress();
        if (kind == ProviderKind.None) revert InvalidProviderKind(kind);
        if (providers[wallet].kind != ProviderKind.None) revert ProviderAlreadyRegistered(wallet);
        providers[wallet] = Provider(kind, true);
        emit ProviderRegistered(wallet, kind);
    }

    /// @notice Enable or disable an enrolled provider without changing its kind or grant bits.
    /// @dev Reactivation restores access from any grants that owners have not revoked.
    function setProviderActive(address wallet, bool active) external onlyAdministrator {
        if (providers[wallet].kind == ProviderKind.None) revert UnknownProvider(wallet);
        if (providers[wallet].active == active) revert UnchangedProviderStatus(wallet, active);
        providers[wallet].active = active;
        emit ProviderStatusChanged(wallet, active);
    }

    /// @notice Return enrollment and active status; an unknown wallet returns (None, false).
    /// @dev `view` reads state; `memory` returns a copy rather than a writable storage reference.
    function getProvider(address wallet) external view returns (Provider memory) { return providers[wallet]; }

    /// @notice Register public metadata for a new immutable record owned by the calling wallet.
    /// @param ciphertextHash Keccak-256 of the exact encrypted envelope, not the plaintext.
    /// @param cid Encrypted object's pointer; checked for 1-128 bytes, not CID validity or availability.
    /// @return recordId New sequential ID. Zero is reserved for unknown records.
    /// @dev `calldata` reads the input without copying it to memory. This function stores metadata;
    /// it neither encrypts a file nor proves that the caller possesses its encryption key.
    function addRecord(bytes32 ciphertextHash, string calldata cid) external returns (uint256 recordId) {
        if (ciphertextHash == bytes32(0)) revert InvalidHash();
        uint256 length = bytes(cid).length;
        if (length == 0 || length > 128) revert InvalidCIDLength(length);
        recordId = nextRecordId++;
        records[recordId] = Record(msg.sender, ciphertextHash, cid);
        emit RecordAdded(recordId, msg.sender, ciphertextHash, cid);
    }

    /// @notice Return public owner/hash/CID metadata; revert if the record does not exist.
    /// @dev A zero owner is the missing-record marker because transaction senders cannot be zero.
    function getRecord(uint256 recordId) public view returns (Record memory) {
        if (records[recordId].owner == address(0)) revert UnknownRecord(recordId);
        return records[recordId];
    }

    /// @notice Read the stored grant bit for an existing record, even if the provider is disabled.
    /// @dev Use canAccess for effective permission: a stored grant alone is insufficient.
    function hasExplicitGrant(uint256 recordId, address wallet) external view returns (bool) {
        getRecord(recordId);
        return explicitGrants[recordId][wallet];
    }

    // Shared internal guard: getRecord rejects missing IDs before checking the caller's ownership.
    function requireOwner(uint256 recordId) private view {
        if (getRecord(recordId).owner != msg.sender) revert NotRecordOwner(recordId, msg.sender);
    }

    /// @notice Let this record's owner grant an active enrolled provider access to this record only.
    /// @dev Duplicate grants revert. Neither administrators nor other patients can grant for the owner.
    function grantAccess(uint256 recordId, address wallet) external {
        requireOwner(recordId);
        if (providers[wallet].kind == ProviderKind.None) revert UnknownProvider(wallet);
        if (!providers[wallet].active) revert InactiveProvider(wallet);
        if (explicitGrants[recordId][wallet]) revert GrantAlreadyExists(recordId, wallet);
        explicitGrants[recordId][wallet] = true;
        emit AccessGranted(recordId, wallet);
    }

    /// @notice Let the owner remove an existing grant, including while its provider is disabled.
    /// @dev Changes future authorization; previously delivered file copies cannot be recalled.
    function revokeAccess(uint256 recordId, address wallet) external {
        requireOwner(recordId);
        if (!explicitGrants[recordId][wallet]) revert GrantDoesNotExist(recordId, wallet);
        explicitGrants[recordId][wallet] = false;
        emit AccessRevoked(recordId, wallet);
    }

    // One ordered policy shared by the view and audited request functions.
    // Check existence first, then ownership: an owner remains allowed even if enrolled and disabled.
    // Other wallets need enrollment, active status, and this record's explicit grant, in that order.
    function accessReason(uint256 recordId, address wallet) private view returns (AccessReason) {
        if (records[recordId].owner == address(0)) return AccessReason.UnknownRecord;
        if (records[recordId].owner == wallet) return AccessReason.OwnerAllowed;
        if (providers[wallet].kind == ProviderKind.None) return AccessReason.UnregisteredProvider;
        if (!providers[wallet].active) return AccessReason.DisabledProvider;
        if (!explicitGrants[recordId][wallet]) return AccessReason.MissingGrant;
        return AccessReason.GrantedProvider;
    }

    /// @notice Read current effective permission; unknown records return false.
    /// @dev This view creates no audit event. The service must recheck it immediately before delivery.
    function canAccess(uint256 recordId, address wallet) public view returns (bool) {
        AccessReason reason = accessReason(recordId, wallet);
        return reason == AccessReason.OwnerAllowed || reason == AccessReason.GrantedProvider;
    }

    /// @notice Record exactly one decision for the caller and assign a unique sequential request ID.
    /// @dev Denial succeeds with allowed=false: reverting would discard the audit event.
    /// Receipt success is not permission. Consumers must inspect allowed and reason.
    /// This event proves a decision at this block, not file delivery or a human reading it.
    function requestAccess(uint256 recordId) external {
        AccessReason reason = accessReason(recordId, msg.sender);
        bool allowed = reason == AccessReason.OwnerAllowed || reason == AccessReason.GrantedProvider;
        emit AccessRequested(nextRequestId++, recordId, msg.sender, allowed, reason);
    }
}
