"""Fetch the pinned published WASM artifact without install scripts or global installs."""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parents[1]
LOCK = json.loads((ROOT / 'artifacts/browser-dependency-lock.json').read_text())
DEST = ROOT / '.research/browser-deps/node_modules/emp-wasm'
ARCHIVE = ROOT / '.research/browser-deps/emp-wasm-0.3.2.tgz'

if not DEST.exists():
    ARCHIVE.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['curl', '-fsSL', '--max-time', '120', LOCK['tarball'], '-o', str(ARCHIVE)], check=True)
    integrity = 'sha512-' + base64.b64encode(hashlib.sha512(ARCHIVE.read_bytes()).digest()).decode()
    if integrity != LOCK['integrity']:
        raise RuntimeError('Published artifact integrity mismatch')
    with tarfile.open(ARCHIVE) as tar:
        members = tar.getmembers()
        for member in members:
            path = Path(member.name)
            if path.is_absolute() or '..' in path.parts or member.issym() or member.islnk():
                raise RuntimeError('Unsafe package member')
        for member in members:
            if member.isfile():
                target = DEST.joinpath(*Path(member.name).parts[1:])
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(tar.extractfile(member).read())
for name, expected in LOCK['files'].items():
    if hashlib.sha256((DEST / name).read_bytes()).hexdigest() != expected:
        raise RuntimeError('Modified or missing pinned backend file: ' + name)
print('Pinned emp-wasm worker, format parser and MIT license hashes verified.')
