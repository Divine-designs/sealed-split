// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

/// @title A permanent record that two people both signed the same private result.
/// @notice Stores only a fingerprint. The terms, the answer and the inputs are not on chain. Either
/// signer can later prove what the fingerprint stands for by showing the values it was made from.
/// A record says "these two addresses both signed this fingerprint at this time" and nothing more:
/// it does not prove the result was computed honestly, and it moves no money.
contract DealRecord is EIP712 {
    struct Record { address first; address second; uint64 at; }
    bytes32 public constant RECEIPT_TYPEHASH = keccak256("Receipt(bytes32 receipt,address first,address second)");
    mapping(bytes32 receipt => Record) public records;
    event Recorded(bytes32 indexed receipt, address indexed first, address indexed second, uint64 at);
    error InvalidParties();
    error AlreadyRecorded();
    error SignatureRejected(address signer);

    constructor() EIP712("Sealed Split Deal Record", "1") {}

    /// @notice The exact digest each person signs for a fingerprint and an ordered pair of signers.
    function digest(bytes32 receipt, address first, address second) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(RECEIPT_TYPEHASH, receipt, first, second)));
    }

    /// @notice Anyone may submit, but only with both signatures over the same fingerprint and pair.
    function record(bytes32 receipt, address first, address second, bytes calldata firstSignature, bytes calldata secondSignature) external {
        if (receipt == bytes32(0) || first == address(0) || second == address(0) || first == second) revert InvalidParties();
        if (records[receipt].at != 0) revert AlreadyRecorded();
        bytes32 signed = digest(receipt, first, second);
        if (!SignatureChecker.isValidSignatureNow(first, signed, firstSignature)) revert SignatureRejected(first);
        if (!SignatureChecker.isValidSignatureNow(second, signed, secondSignature)) revert SignatureRejected(second);
        records[receipt] = Record(first, second, uint64(block.timestamp));
        emit Recorded(receipt, first, second, uint64(block.timestamp));
    }
}
