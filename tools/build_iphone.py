import argparse
import hashlib
from pathlib import Path
import shutil

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description='Package the standalone game for iPhone home-screen use')
parser.add_argument('--source', type=Path, required=True, help='Built standalone YuanHaiGao_Explore.html')
parser.add_argument('--output', type=Path, default=root / 'docs')
args = parser.parse_args()
text = args.source.read_text(encoding='utf-8')
assert '<!-- IPHONE_APP -->' not in text, 'Provide the original standalone release'
assert 'id="asset-campus"' in text and 'id="asset-student"' in text
output = args.output
output.mkdir(parents=True, exist_ok=True)
for name in ('manifest.webmanifest', 'install.js', 'iphone.css', 'README_iPhone.md'):
    shutil.copyfile(root / 'webapp' / name, output / name)
icons = output / 'icons'
icons.mkdir(exist_ok=True)
for size in (180, 192, 512):
    source = root / 'webapp/icons' / f'icon-{size}.png'
    shutil.copyfile(source, icons / source.name)
metadata = '''<!-- IPHONE_APP -->
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-title" content="元海高">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="theme-color" content="#B02930">
    <link rel="apple-touch-icon" sizes="180x180" href="./icons/icon-180.png">
    <link rel="manifest" href="./manifest.webmanifest">
    <link rel="stylesheet" href="./iphone.css">
'''
text = text.replace('</head>', metadata + '</head>', 1)
text = text.replace('</body>', '<script src="./install.js" defer></script>\n</body>', 1)
(output / 'index.html').write_text(text, encoding='utf-8', newline='\n')
(output / '.nojekyll').touch()
digest = hashlib.sha256()
for path in sorted(p for p in output.rglob('*') if p.is_file() and p.name != 'sw.js'):
    digest.update(path.relative_to(output).as_posix().encode())
    digest.update(path.read_bytes())
worker = (root / 'webapp/sw.js').read_text(encoding='utf-8').replace('__BUILD__', digest.hexdigest()[:16])
(output / 'sw.js').write_text(worker, encoding='utf-8', newline='\n')
print('iPhone web app built', output)
