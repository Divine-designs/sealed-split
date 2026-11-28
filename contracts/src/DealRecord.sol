// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title A permanent record that two people both signed the same private result.
/// @notice Stores only a time against a fingerprint and the two signers. The terms, the answer and
/// the inputs are not on chain. Either signer can later prove what the fingerprint stands for by
/// showing the values it was made from. A record says "these two addresses both signed this
/// fingerprint, and it was recorded at this time" and nothing more: it does not prove the result was
/// computed honestly, and it moves no money.
/// @dev A record is keyed by the fingerprint together with the ordered pair, so nobody else can
/// occupy a fingerprint: a different pair recording the same fingerprint makes a different record.
contract DealRecord is EIP712 {
    bytes32 public constant RECEIPT_TYPEHASH = keccak256("Receipt(bytes32 receipt,address first,address second,uint64 deadline)");
    mapping(bytes32 id => uint64) private _recordedAt;
    event Recorded(bytes32 indexed receipt, address indexed first, address indexed second, uint64 at);
    error InvalidParties();
    error AlreadyRecorded();
    error Expired();
    error SignatureRejected(address signer);

    constructor() EIP712("Sealed Split Deal Record", "2") {}

    /// @notice The exact digest each person signs.
    function digest(bytes32 receipt, address first, address second, uint64 deadline) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(RECEIPT_TYPEHASH, receipt, first, second, deadline)));
    }

    /// @notice When this fingerprint was recorded by exactly this ordered pair; zero if it never was.
    function recordedAt(bytes32 receipt, address first, address second) external view returns (uint64) {
        return _recordedAt[keccak256(abi.encode(receipt, first, second))];
    }

    /// @notice Anyone may submit, but only before the deadline both signed and only with both
    /// signatures over the same fingerprint, pair and deadline.
    function record(bytes32 receipt, address first, address second, uint64 deadline, bytes calldata firstSignature, bytes calldata secondSignature) external {
        if (receipt == bytes32(0) || first == address(0) || second == address(0) || first == second) revert InvalidParties();
        if (block.timestamp > deadline) revert Expired();
        bytes32 id = keccak256(abi.encode(receipt, first, second));
        if (_recordedAt[id] != 0) revert AlreadyRecorded();
        bytes32 signed = digest(receipt, first, second, deadline);
        if (!_signed(first, signed, firstSignature)) revert SignatureRejected(first);
        if (!_signed(second, signed, secondSignature)) revert SignatureRejected(second);
        // forge-lint: disable-next-line(unsafe-typecast)
        uint64 at = uint64(block.timestamp);
        _recordedAt[id] = at;
        emit Recorded(receipt, first, second, at);
    }

    // A person's own key always counts, including for an account that has been given code
    // (EIP-7702). A contract wallet is asked through ERC-1271.
    function _signed(address signer, bytes32 hash, bytes calldata signature) private view returns (bool) {
        (address recovered, ECDSA.RecoverError problem, ) = ECDSA.tryRecover(hash, signature);
        if (problem == ECDSA.RecoverError.NoError && recovered == signer) return true;
        return signer.code.length != 0 && SignatureChecker.isValidERC1271SignatureNow(signer, hash, signature);
    }
}
