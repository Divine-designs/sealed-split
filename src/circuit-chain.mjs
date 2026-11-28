import { concat, hexToBytes, sha256, stringToHex, toHex } from 'viem';
import { toBristol } from './bristol.mjs';
const abi = [
  { type: 'function', name: 'circuitInfo', stateMutability: 'view', inputs: [{ type: 'uint256' }],
    outputs: ['nIn', 'nOut', 'nState', 'gateCount'].map(name => ({ name, type: 'uint32' })) },
  { type: 'function', name: 'netlist', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'bytes' }] },
];
export async function assertCircuitSnapshot(session, client, blockNumber) {
  const [info, hex] = await Promise.all(['circuitInfo', 'netlist'].map(functionName =>
    client.readContract({ address: session.processor, abi, functionName, args: [session.circuitId], blockNumber })));
  if (!Array.isArray(info) || info.length !== 4 || info.map(String).join(',') !== '12,5,0,39' ||
      typeof hex !== 'string' || !/^0x[0-9a-fA-F]{546}$/.test(hex)) throw new Error('Unsupported on-chain circuit');
  const identity = sha256(concat([stringToHex('private-tapeout-lab/circuit/v1\0'), toHex(12, { size: 4 }), toHex(5, { size: 4 }), hex]));
  if (identity !== session.circuitDigest) throw new Error('On-chain circuit digest mismatch');
  const compiled = toBristol({ nIn: 12, nOut: 5, netlist: hexToBytes(hex) });
  if (sha256(compiled.binary) !== session.programDigest) throw new Error('On-chain compiled program mismatch');
  return compiled;
}
