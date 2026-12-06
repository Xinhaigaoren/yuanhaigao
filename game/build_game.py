import argparse
import base64
import gzip
import json
import re
import shutil
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parent


def content(path):
    return path.read_text(encoding='utf-8')


def binary_tag(identifier, source):
    data = gzip.compress(source.read_bytes(), compresslevel=7, mtime=0)
    value = base64.b64encode(data).decode('ascii')
    return f'<script type="application/octet-stream" id="{identifier}">{value}</script>'


def brand_image(source, label):
    media_types = {'.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml'}
    mime = media_types[source.suffix]
    data = base64.b64encode(source.read_bytes()).decode('ascii')
    return f'<img alt="{label}" draggable="false" src="data:{mime};base64,{data}">'


def build(esbuild, out, android_assets=None):
    vendor = ROOT / 'vendor' / 'three'
    loader = vendor / 'examples' / 'jsm' / 'loaders' / 'GLTFLoader.js'
    bundle = subprocess.check_output([
        esbuild, str(ROOT / 'src' / 'app.js'), '--bundle', '--platform=browser',
        '--format=iife', '--target=chrome110', '--minify', '--legal-comments=inline', '--charset=utf8',
        f'--alias:three={vendor / "build" / "three.module.js"}',
        f'--alias:three/addons/loaders/GLTFLoader.js={loader}',
    ], cwd=ROOT).decode('utf-8')
    bundle = re.sub(r'</script', r'<\\/script', bundle, flags=re.IGNORECASE)
    assets = []
    for key, original, mobile in (('asset-campus','campus_raw.glb','campus.glb'),
                                  ('asset-student','Student.glb','student.glb')):
        if android_assets is None:
            source = ROOT / original
            if not source.is_file():
                source = ROOT.parent / 'android/app/src/main/assets' / mobile
            assets.append(binary_tag(key, source))
        else:
            android_assets.mkdir(parents=True, exist_ok=True)
            destination = android_assets / mobile
            if (ROOT / original).is_file():
                shutil.copyfile(ROOT / original, destination)
            elif not destination.is_file():
                raise FileNotFoundError(f'Missing model: {original}')
            assets.append(f'<script type="application/octet-stream" id="{key}" data-src="{mobile}"></script>')
    plan = json.loads(content(ROOT / 'site_plan.json'))
    map_keys = ('origin_px', 'meters_per_pixel', 'boundary', 'surfaces', 'buildings', 'routes', 'stair_markers', 'sports')
    plan = {key: plan[key] for key in map_keys if key in plan}
    config = {'world': json.loads(content(ROOT / 'colliders.json')), 'plan': plan}
    data = json.dumps(config, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')
    assets.append(f'<script type="application/json" id="game-data">{data}</script>')
    notice = content(vendor / 'LICENSE').replace('--', '–')
    astronomy = content(ROOT / 'vendor/astronomy/LICENSE')
    star_credit = 'Bright Star Catalogue, 5th Revised Ed. (Hoffleit & Warren, 1991), CDS V/50, J2000 positions and visual magnitudes.'
    assets.append(f'<!--\nThird-party notices\n\n{notice}\n{astronomy}\n{star_credit}\n-->')
    template = content(ROOT / 'src' / 'index.html')
    styles = '\n'.join(content(ROOT / 'src' / sheet) for sheet in (
        'style.css', 'settings.css', 'map.css', 'touch.css', 'brand.css', 'activities.css', 'lan.css', 'items.css'))
    page = template.replace('/* GAME_STYLE */', styles)
    brand = ROOT / 'src' / 'brand'
    first_mark, = (p for p in brand.glob('xinhgr.*') if p.suffix in ('.png', '.jpg', '.svg'))
    page = page.replace('<!-- INTRO_BRAND -->', brand_image(first_mark, '新海高人'))
    page = page.replace('<!-- INTRO_GAME -->', brand_image(brand / 'yuanhaigao.svg', '元海高'))
    page = page.replace('<!-- GAME_ASSETS -->', '\n    '.join(assets)).replace('/* GAME_SCRIPT */', bundle)
    out.write_text(page, encoding='utf-8')
    print(f'{out.name} · {out.stat().st_size:,} bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Bundle the campus exploration game as a single offline HTML file.')
    parser.add_argument('--esbuild', default=shutil.which('esbuild'))
    output = parser.add_mutually_exclusive_group()
    output.add_argument('--output', type=Path)
    output.add_argument('--android-assets', type=Path, help='Write index.html and its local model assets to this directory.')
    settings = parser.parse_args()
    if not settings.esbuild:
        parser.error('Supply the path to esbuild with --esbuild.')
    out = settings.android_assets / 'index.html' if settings.android_assets else settings.output or ROOT / 'YuanHaiGao_Explore.html'
    build(settings.esbuild, out, settings.android_assets)
