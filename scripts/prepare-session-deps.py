"""Install exact npm lockfile tarballs without install scripts (curl-only network).
Normal environments may use npm ci --ignore-scripts instead.
"""
import base64, concurrent.futures, hashlib, io, json, pathlib, subprocess, tarfile
ROOT = pathlib.Path(__file__).resolve().parents[1]
CACHE = ROOT / '.research/session-tarballs'
CACHE.mkdir(parents=True, exist_ok=True)
packages = json.loads((ROOT / 'package-lock.json').read_text())['packages']
def install(item):
    name, spec = item
    if not name:
        return
    if not name.startswith('node_modules/') or '..' in pathlib.PurePosixPath(name).parts:
        raise ValueError('Unsafe dependency path')
    integrity = spec['integrity']
    algorithm, digest = integrity.split('-', 1)
    if algorithm != 'sha512' or not spec['resolved'].startswith('https://registry.npmjs.org/'):
        raise ValueError('Unexpected registry/integrity')
    archive = CACHE / (name.replace('/', '_') + '.tgz')
    data = archive.read_bytes() if archive.exists() else b''
    if base64.b64encode(hashlib.sha512(data).digest()).decode() != digest:
        temporary = archive.with_suffix('.download')
        subprocess.run(['curl', '-fsSL', '--max-time', '45', spec['resolved'], '-o', str(temporary)], check=True)
        data = temporary.read_bytes()
        if base64.b64encode(hashlib.sha512(data).digest()).decode() != digest:
            raise ValueError('Tarball integrity mismatch: ' + name)
        temporary.replace(archive)
    target = ROOT / name
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as tar:
        for member in tar:
            parts = pathlib.PurePosixPath(member.name).parts
            if not parts or parts[0] != 'package' or '..' in parts or member.issym() or member.islnk():
                raise ValueError('Unsafe tar member')
            dest = target.joinpath(*parts[1:])
            if member.isdir():
                dest.mkdir(parents=True, exist_ok=True)
            elif member.isfile():
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(tar.extractfile(member).read())
            else:
                raise ValueError('Unsupported archive member')
    print(name + '@' + spec['version'], flush=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    list(pool.map(install, packages.items()))
