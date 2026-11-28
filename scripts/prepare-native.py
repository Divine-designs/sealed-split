"""Fetch pinned research dependencies and apply narrowly scoped local patches.

No system install. Requires Python 3, curl, tar, and a CMake binary for building.
The macOS CMake wheel used in the recorded run is installed separately.
"""
import difflib
import hashlib
import json
import subprocess
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RESEARCH = ROOT / '.research'
LOCK = json.loads((ROOT / 'artifacts/native-dependencies.json').read_text())
RESEARCH.mkdir(exist_ok=True)
patches = []

for dependency in LOCK['dependencies']:
    name = dependency['name']
    destination = RESEARCH / (name + '-main')
    archive = RESEARCH / (name + '.tar.gz')
    if not destination.exists():
        subprocess.run(['curl', '-fsSL', '--max-time', '60', dependency['sourceArchive'],
                        '-o', str(archive)], check=True)
        with tarfile.open(archive) as tar:
            if tar.pax_headers.get('comment') != dependency['commit']:
                raise RuntimeError('Archive commit identity mismatch: ' + name)
            for member in tar.getmembers():
                path = Path(member.name)
                if path.is_absolute() or '..' in path.parts or member.issym() or member.islnk():
                    raise RuntimeError('Unexpected archive path/link: ' + member.name)
        destination.mkdir()
        subprocess.run(['tar', '-xzf', str(archive), '--strip-components=1', '-C', str(destination)], check=True)

def replace(path, old, new):
    source = path.read_text()
    # Idempotence: the expected patched spelling must exist on a repeat run.
    if old not in source:
        if new not in source:
            raise RuntimeError('Unexpected upstream source at ' + str(path))
        return
    changed = source.replace(old, new)
    relative = str(path.relative_to(RESEARCH))
    patches.extend(difflib.unified_diff(source.splitlines(True), changed.splitlines(True),
                                      fromfile=relative, tofile=relative))
    path.write_text(changed)

# Network binding only; keep all ephemeral research listeners on loopback.
replace(RESEARCH / 'emp-tool-main/emp-tool/runtime/io/tcp_socket.h',
        'htonl(INADDR_ANY)', 'htonl(INADDR_LOOPBACK)')
# Current emp-tool introduced same-named helpers in namespace emp. Explicitly
# select the original AG2PC global helpers; no arithmetic or crypto is changed.
for relative in ['backend/triple_pool.h', 'backend/protocol.h']:
    path = RESEARCH / 'emp-ag2pc-main/emp-ag2pc' / relative
    source = path.read_text()
    changed = source.replace('    joinNclean(res);', '    ::joinNclean(res);')
    changed = changed.replace(' ^ bit0_mask;', ' ^ ::bit0_mask;')
    changed = changed.replace('(bit0_mask & mask_s)', '(::bit0_mask & mask_s)')
    changed = changed.replace('(both & bit0_mask)', '(both & ::bit0_mask)')
    if source != changed:
        relative_path = str(path.relative_to(RESEARCH))
        patches.extend(difflib.unified_diff(source.splitlines(True), changed.splitlines(True),
                                          fromfile=relative_path, tofile=relative_path))
        path.write_text(changed)
# Let the session own an explicitly supplied second IPC channel. Existing TCP
# constructor behavior remains unchanged when the optional argument is absent.
replace(RESEARCH / 'emp-ag2pc-main/emp-ag2pc/backend/protocol.h',
        'AG2PCProtocol(NetIO *io, ThreadPool *pool_, int party_, int ssp = 40)\n      : io(io), sib_owned(io->make_sibling()), sib(sib_owned.get()),',
        'AG2PCProtocol(NetIO *io, ThreadPool *pool_, int party_, int ssp = 40, std::unique_ptr<NetIO> supplied_sibling = nullptr)\n      : io(io), sib_owned(supplied_sibling ? std::move(supplied_sibling) : io->make_sibling()), sib(sib_owned.get()),')
replace(RESEARCH / 'emp-ag2pc-main/emp-ag2pc/session/ag2pc_session.h',
        'AG2PCSession(NetIO* io, ThreadPool* pool, int party, int ssp = 40)\n      : proto_(io, pool, party, ssp), engine_{&proto_} {}',
        'AG2PCSession(NetIO* io, ThreadPool* pool, int party, int ssp = 40, std::unique_ptr<NetIO> supplied_sibling = nullptr)\n      : proto_(io, pool, party, ssp, std::move(supplied_sibling)), engine_{&proto_} {}')
if patches:
    patch_file = ROOT / 'artifacts/native-local-patches.diff'
    with patch_file.open('a') as file:
        file.write(''.join(patches))

# A separate include overlay corrupts a ciphertext only in the adversarial test
# target. The normal binary never uses this header.
header = RESEARCH / 'emp-ag2pc-main/emp-ag2pc/backend/pass_ctx.h'
source = header.read_text()
marker = '        send_io->send_data(slot->G.data(), (size_t)2 * slot->n * sizeof(block));'
assert source.count(marker) == 1
fault = ('        if (slot->n > 0) std::memset(slot->G.data(), 0, (size_t)2 * slot->n * sizeof(block));\n' + marker)
overlay = RESEARCH / 'fault-overlay/emp-ag2pc/backend/pass_ctx.h'
overlay.parent.mkdir(parents=True, exist_ok=True)
overlay.write_text(source.replace(marker, fault))
print('Pinned sources prepared; compatibility patches and fault-only overlay recorded.')
