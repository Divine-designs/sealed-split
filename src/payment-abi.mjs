// Generated subset of the pinned reference core and active adapter ABI.
export const settlementABI = [
  {
    "type": "function",
    "name": "settle",
    "inputs": [
      {
        "name": "s",
        "type": "tuple",
        "internalType": "struct ConsentSettlement.Settlement",
        "components": [
          {
            "name": "escrow",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "jobId",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "client",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "provider",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "token",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "payoutReceiver",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "budget",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "priorSettled",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "cumulativeGross",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "platformFeeBP",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "evaluatorFeeBP",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "platformTreasury",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "deadline",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "nonce",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "sessionHash",
            "type": "bytes32",
            "internalType": "bytes32"
          },
          {
            "name": "termsHash",
            "type": "bytes32",
            "internalType": "bytes32"
          },
          {
            "name": "deliverable",
            "type": "bytes32",
            "internalType": "bytes32"
          }
        ]
      },
      {
        "name": "clientSignature",
        "type": "bytes",
        "internalType": "bytes"
      },
      {
        "name": "providerSignature",
        "type": "bytes",
        "internalType": "bytes"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "settlementDigest",
    "inputs": [
      {
        "name": "s",
        "type": "tuple",
        "internalType": "struct ConsentSettlement.Settlement",
        "components": [
          {
            "name": "escrow",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "jobId",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "client",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "provider",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "token",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "payoutReceiver",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "budget",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "priorSettled",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "cumulativeGross",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "platformFeeBP",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "evaluatorFeeBP",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "platformTreasury",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "deadline",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "nonce",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "sessionHash",
            "type": "bytes32",
            "internalType": "bytes32"
          },
          {
            "name": "termsHash",
            "type": "bytes32",
            "internalType": "bytes32"
          },
          {
            "name": "deliverable",
            "type": "bytes32",
            "internalType": "bytes32"
          }
        ]
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "stateMutability": "view"
  }
];
export const claimABI = [
  {
    "type": "function",
    "name": "paused",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "pendingClaimHash",
    "inputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "submitClaim",
    "inputs": [
      {
        "name": "jobId",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "cumulativeAmount",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "deliverable",
        "type": "bytes32",
        "internalType": "bytes32"
      },
      {
        "name": "optParams",
        "type": "bytes",
        "internalType": "bytes"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "submittedClaimHash",
    "inputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool",
        "internalType": "bool"
      }
    ],
    "stateMutability": "view"
  }
];
