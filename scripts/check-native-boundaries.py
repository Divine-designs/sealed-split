"""Malformed local-client input and public-context checks for the posted profile."""
import asyncio
import hashlib
import json
import secrets
import socket
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARTIFACT = ROOT / 'artifacts/claude-posted-price-4.tapnet.hex'
NETLIST = bytes.fromhex(ARTIFACT.read_text().strip()[2:])
DIGEST = hashlib.sha256(b'private-tapeout-lab/circuit/v1\0' +
    (12).to_bytes(4, 'big') + (5).to_bytes(4, 'big') + NETLIST).hexdigest()
LAYOUT = hashlib.sha256(b'private-tapeout-lab/native-layout/v2|emp-ag2pc-a245ca0-ipc|posted'
    b'|ALICE-first-6|BOB-next-6|PUBLIC-found-plus-4-onehot').hexdigest()

async def rejected(name, expected, *, own='110000', profile='posted', digest=DIGEST,
                   layout=LAYOUT, peer_role=2):
    left, right = socket.socketpair()
    sibling_left, sibling_right = socket.socketpair()
    channels = [left, right, sibling_left, sibling_right]
    session = secrets.token_hex(32)
    child = None
    try:
        child = await asyncio.create_subprocess_exec(str(ROOT / 'build/native/tapeout-2pc'),
            '1', str(left.fileno()), str(sibling_left.fileno()), str(ARTIFACT), digest, session, profile,
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE, pass_fds=(left.fileno(), sibling_left.fileno()))
        left.close(); sibling_left.close()
        right.sendall(bytes.fromhex(DIGEST + session + layout) + bytes([peer_role]))
        stdout, stderr = await asyncio.wait_for(child.communicate((own + '\n').encode()), timeout=25)
        assert child.returncode == 2 and expected.encode() in stderr and b'{"party":' not in stdout, (name, stdout, stderr)
        return {'name': name, 'rejectedBeforeResult': True, 'error': stderr.decode().strip()}
    finally:
        for channel in channels:
            channel.close()
        if child and child.returncode is None:
            child.kill()
            await child.wait()

async def main():
    checks = []
    checks.append(await rejected('wrong private input length', 'Own input length/bits', own='1100'))
    checks.append(await rejected('non-binary private input', 'Own input length/bits', own='11000x'))
    checks.append(await rejected('unknown ownership profile', 'Unknown input ownership profile', profile='anything'))
    checks.append(await rejected('wrong expected artifact identity', 'Artifact identity mismatch', digest='00' * 32))
    checks.append(await rejected('peer layout/protocol mismatch', 'Peer session or artifact mismatch', layout='00' * 32))
    checks.append(await rejected('peer claims same role', 'Peer session or artifact mismatch', peer_role=1))
    (ROOT / 'artifacts/native-boundary-report.json').write_text(json.dumps(checks, indent=2) + '\n')
    print(f'{len(checks)} malformed-input/context checks rejected before result')

if __name__ == '__main__':
    asyncio.run(main())
