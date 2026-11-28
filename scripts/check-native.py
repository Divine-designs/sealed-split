"""Exercise two native processes over private inherited OS socket pairs.

The harness knows both synthetic test inputs. Each child receives only its own
input, plus public context. This is a protocol experiment, not user isolation
from a compromised host or a production client.
"""
import asyncio
import argparse
import hashlib
import json
import secrets
import socket
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PARSER = argparse.ArgumentParser()
PARSER.add_argument('--exhaustive', action='store_true')
PARSER.add_argument('--profile', choices=['selector', 'posted'], default='selector')
ARGS = PARSER.parse_args()
PROFILE = ARGS.profile
OWN_BITS = 6 if PROFILE == 'posted' else 4
INPUT_COUNT = 2 * OWN_BITS
LAYOUT = (f'private-tapeout-lab/native-layout/v2|emp-ag2pc-a245ca0-ipc|{PROFILE}'
          f'|ALICE-first-{OWN_BITS}|BOB-next-{OWN_BITS}|PUBLIC-found-plus-4-onehot')
LAYOUT_DIGEST = hashlib.sha256(LAYOUT.encode()).hexdigest()
BINARY = ROOT / 'build/native/tapeout-2pc'
FAULT_BINARY = ROOT / 'build/native/tapeout-2pc-fault'
ARTIFACT = ROOT / ('artifacts/claude-posted-price-4.tapnet.hex' if PROFILE == 'posted' else 'artifacts/selector-4.tapnet.hex')
NETLIST = bytes.fromhex(ARTIFACT.read_text().strip()[2:])
DIGEST = hashlib.sha256(b'private-tapeout-lab/circuit/v1\0' +
                        INPUT_COUNT.to_bytes(4, 'big') + (5).to_bytes(4, 'big') + NETLIST).hexdigest()

def bits(mask):
    return ''.join(str((mask >> i) & 1) for i in range(OWN_BITS))

def oracle(a, b):
    if PROFILE == 'posted':
        tick = (a >> 4) ^ (b >> 4)
        return tick if ((a & b) >> tick) & 1 else -1
    return next((i for i in range(4) if ((a & b) >> i) & 1), -1)

async def run(a, b, *, mismatch=False, fault=False, artifact=ARTIFACT, digest=DIGEST,
              bob_artifact=None, bob_digest=None):
    # Public context is synthetic. Wallet identities and real escrow binding are pending.
    session = hashlib.sha256(json.dumps({'case': 'local-synthetic', 'version': 1,
        'nonce': secrets.token_hex(32), 'circuit': digest, 'order': [0, 1, 2, 3],
        'profile': PROFILE, 'layout': LAYOUT_DIGEST}, sort_keys=True).encode()).hexdigest()
    left, right = socket.socketpair()
    left_sibling, right_sibling = socket.socketpair()
    channels = [left, right, left_sibling, right_sibling]
    children = []
    try:
        for role, pair, binary in [(1, (left, left_sibling), FAULT_BINARY if fault else BINARY),
                                    (2, (right, right_sibling), BINARY)]:
            path = bob_artifact if role == 2 and bob_artifact else artifact
            identity = bob_digest if role == 2 and bob_digest else digest
            args = [str(binary), str(role), *(str(sock.fileno()) for sock in pair),
                    str(path), identity, '00' * 32 if mismatch and role == 2 else session, PROFILE]
            children.append(await asyncio.create_subprocess_exec(*args,
                stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE, pass_fds=tuple(sock.fileno() for sock in pair)))
        for channel in channels:
            channel.close()
        output = await asyncio.wait_for(asyncio.gather(
            children[0].communicate((bits(a) + '\n').encode()),
            children[1].communicate((bits(b) + '\n').encode())), timeout=25)
        result = []
        for child, (stdout, stderr) in zip(children, output):
            lines = [line for line in stdout.decode().splitlines() if line.startswith('{"party":')]
            result.append({'code': child.returncode, 'result': json.loads(lines[0]) if lines else None,
                           'stderr': stderr.decode(errors='replace')[:2000]})
        return result
    finally:
        for channel in channels:
            channel.close()
        for child in children:
            if child.returncode is None:
                child.kill()
        if children:
            await asyncio.gather(*(child.wait() for child in children))

async def interrupted_peer():
    left, right = socket.socketpair()
    first, second = socket.socketpair()
    channels = [left, right, first, second]
    session = secrets.token_hex(32)
    child = None
    try:
        child = await asyncio.create_subprocess_exec(str(BINARY), '1', str(left.fileno()),
            str(first.fileno()), str(ARTIFACT), DIGEST, session, PROFILE,
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE, pass_fds=(left.fileno(), first.fileno()))
        left.close(); first.close()
        # Send the valid public handshake, then drop both peer channels before OT.
        right.sendall(bytes.fromhex(DIGEST + session + LAYOUT_DIGEST) + b'\x02')
        right.close(); second.close()
        stdout, stderr = await asyncio.wait_for(child.communicate((bits(3) + '\n').encode()), timeout=25)
        assert child.returncode != 0 and b'{"party":' not in stdout, (stdout, stderr)
        return {'code': child.returncode, 'error': stderr.decode(errors='replace').strip()}
    finally:
        for channel in channels:
            channel.close()
        if child and child.returncode is None:
            child.kill()
            await child.wait()

async def main():
    exhaustive = ARGS.exhaustive
    pairs = [(a, b) for a in range(2 ** OWN_BITS) for b in range(2 ** OWN_BITS)] if exhaustive else [
        (0, 0), (15, 0), (0, 15), (15, 15), (3, 6), (8, 8), (5, 10), (10, 5)]
    samples = []
    for index, (a, b) in enumerate(pairs):
        parties = await run(a, b)
        for entry in parties:
            assert entry['code'] == 0, entry
            assert entry['result']['selected'] == oracle(a, b), entry
        samples.extend(entry['result'] for entry in parties)
        if (index + 1) % 128 == 0:
            print(f'Verified {index + 1}/{len(pairs)} pairs', flush=True)
    mismatch = await run(3, 6, mismatch=True)
    assert all(entry['code'] != 0 and entry['result'] is None and
               'Peer session or artifact mismatch' in entry['stderr'] for entry in mismatch), mismatch
    with tempfile.TemporaryDirectory(prefix='tapeout-artifact-check-') as temporary:
        different = bytearray(NETLIST)
        different[1:4] = b'\0\0\0'  # Valid changed NAND input, different function.
        other_path = Path(temporary) / 'different.hex'
        other_path.write_text('0x' + different.hex() + '\n')
        other_digest = hashlib.sha256(b'private-tapeout-lab/circuit/v1\0' +
            INPUT_COUNT.to_bytes(4, 'big') + (5).to_bytes(4, 'big') + different).hexdigest()
        artifact_mismatch = await run(3, 6, bob_artifact=other_path, bob_digest=other_digest)
        assert all(entry['code'] != 0 and entry['result'] is None and
            'Peer session or artifact mismatch' in entry['stderr'] for entry in artifact_mismatch), artifact_mismatch
    interruption = await interrupted_peer()
    faults = []
    for _ in range(8):
        fault = await run(3, 6, fault=True)
        # Require the honest evaluator to reject; the malicious process's status
        # is not evidence of security. No incorrect or provisional output allowed.
        assert fault[1]['code'] != 0 and fault[1]['result'] is None, fault
        faults.append(fault)
    report = {
        'status': 'UNAUDITED_LOCAL_2PC_RESEARCH', 'profile': PROFILE,
        'inputPairs': len(pairs), 'inputCount': INPUT_COUNT, 'outputCount': 5,
        'successfulPartyExecutions': len(samples), 'sessionMismatchRejectedByBoth': True,
        'artifactMismatchRejectedByBoth': True, 'interruptedPeerProducedNoResult': True,
        'interruption': interruption,
        'corruptGarblerTrials': len(faults), 'honestEvaluatorRejectedCorruption': True,
        'faultErrors': sorted({entry[1]['stderr'].strip() for entry in faults}),
        'transport': 'Inherited AF_UNIX socket pairs; no listening port or remote peer authentication',
        'inputDelivery': f'Each child receives only its own {OWN_BITS} synthetic bits on stdin; EMP handles OT',
        'circuitDigest': DIGEST, 'layoutDigest': LAYOUT_DIGEST,
        'measurements': {'minElapsedUs': min(s['elapsedUs'] for s in samples),
            'maxElapsedUs': max(s['elapsedUs'] for s in samples),
            'minSentBytes': min(s['sentBytes'] for s in samples),
            'maxSentBytes': max(s['sentBytes'] for s in samples),
            'executedAnds': sorted({s['executedAnds'] for s in samples})},
        'limitations': ['Imported implementation and local patches are unaudited',
            'Zeroed garbled-table tests are not a proof against arbitrary malicious parties',
            'No remote authenticated transport or wallet signatures',
            'No replay registry or on-chain settlement',
            'Public-output inference remains; private inputs include synthetic coins, not a user-client RNG',
            'No public-output probability or outcome-fairness guarantee beyond the tested function']}
    filename = 'native-posted-report.json' if PROFILE == 'posted' else 'native-report.json'
    (ROOT / 'artifacts' / filename).write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2), flush=True)

if __name__ == '__main__':
    asyncio.run(main())
