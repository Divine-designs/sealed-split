"""Fetch or verify the exact Solidity source files used by the local tests.

Downloads only into .research, never installs globally. Existing mismatched files
fail verification instead of being overwritten. No network is needed if present.
"""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parents[1]
LOCK = json.loads((ROOT / 'artifacts/settlement-dependencies.json').read_text())
BASE = ROOT / '.research/settlement-deps'
SOURCES = {
    'okx-base': ('okx/base-contracts', 'contracts'),
    'openzeppelin': ('OpenZeppelin/openzeppelin-contracts', 'contracts'),
    'openzeppelin-upgradeable': ('OpenZeppelin/openzeppelin-contracts-upgradeable', 'contracts'),
    'forge-std': ('foundry-rs/forge-std', 'src'),
}

for name, lock in LOCK.items():
    destination = BASE / name
    if not destination.exists():
        repo, source = SOURCES[name]
        url = f"https://codeload.github.com/{repo}/tar.gz/{lock['commit']}"
        data = subprocess.check_output(['curl', '-fsSL', '--max-time', '90', url])
        with tarfile.open(fileobj=io.BytesIO(data)) as archive:
            if archive.pax_headers.get('comment') != lock['commit']:
                raise RuntimeError('Archive commit mismatch: ' + name)
            staged = {}
            for member in archive.getmembers():
                path = Path(member.name)
                if path.is_absolute() or '..' in path.parts:
                    raise RuntimeError('Unsafe archive path')
                if len(path.parts) < 3 or path.parts[1] != source:
                    continue
                relative = str(Path(*path.parts[2:]))
                if relative not in lock['files']:
                    continue
                if not member.isfile():
                    raise RuntimeError('Expected regular source file')
                content = archive.extractfile(member).read()
                if hashlib.sha256(content).hexdigest() != lock['files'][relative]:
                    raise RuntimeError('Source hash mismatch: ' + relative)
                staged[relative] = content
            if set(staged) != set(lock['files']):
                raise RuntimeError('Missing pinned source files: ' + name)
            for relative, content in staged.items():
                target = destination / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(content)
    for relative, expected in lock['files'].items():
        path = destination / relative
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise RuntimeError('Local dependency missing or modified: ' + str(path))
    print(name + ': all pinned Solidity source hashes verified')
