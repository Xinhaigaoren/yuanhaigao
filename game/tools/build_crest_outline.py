"""Trace the supplied school badge into closed particle paths. Requires Pillow."""
import argparse
from collections import defaultdict, deque
import hashlib
import json
import math
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
CENTER = (145.5, 147.5)
SCALE = 126.0
INK_THRESHOLD = 35


def components(pixels):
    remaining = set(pixels)
    groups = []
    while remaining:
        first = min(remaining)
        remaining.remove(first)
        group, queue = {first}, deque([first])
        while queue:
            x, y = queue.popleft()
            for neighbour in ((x+1,y), (x-1,y), (x,y+1), (x,y-1)):
                if neighbour in remaining:
                    remaining.remove(neighbour)
                    queue.append(neighbour)
                    group.add(neighbour)
        groups.append(group)
    return groups


def area(path):
    return sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(path,path[1:]))/2


def contours(pixels, width, height):
    adjacency = defaultdict(list)
    edges = set()
    for y in range(-1, height):
        for x in range(-1, width):
            corners = [(x,y),(x+1,y),(x+1,y+1),(x,y+1)]
            mask = sum((1<<i) for i,p in enumerate(corners) if p in pixels)
            mids = [(2*x+1,2*y),(2*x+2,2*y+1),(2*x+1,2*y+2),(2*x,2*y+1)]
            crossed = [i for i in range(4) if bool(mask & (1<<i)) != bool(mask & (1<<((i+1)%4)))]
            pairs = []
            if len(crossed) == 2:
                pairs = [crossed]
            elif mask == 5:
                pairs = [(3,0),(1,2)]
            elif mask == 10:
                pairs = [(0,1),(2,3)]
            for a,b in pairs:
                p,q = mids[a],mids[b]
                adjacency[p].append(q)
                adjacency[q].append(p)
                edges.add(tuple(sorted((p,q))))
    assert all(len(neighbours)==2 for neighbours in adjacency.values())
    paths = []
    while edges:
        start = min(edges)[0]
        path, current = [start], start
        while True:
            next_point = next(p for p in adjacency[current] if tuple(sorted((current,p))) in edges)
            edges.remove(tuple(sorted((current,next_point))))
            current = next_point
            path.append(current)
            if current == start:
                break
        path = [(x/2,y/2) for x,y in path]
        if abs(area(path)) >= 2:
            paths.append(path)
    return paths


def simplify(points, tolerance=.5):
    if len(points) <= 2:
        return points
    a,b = points[0],points[-1]
    dx,dy = b[0]-a[0],b[1]-a[1]
    length2 = dx*dx+dy*dy
    distances = []
    for point in points[1:-1]:
        ratio = max(0,min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/length2)) if length2 else 0
        distances.append(math.hypot(point[0]-a[0]-ratio*dx,point[1]-a[1]-ratio*dy))
    if distances and max(distances) > tolerance:
        split = distances.index(max(distances))+1
        return simplify(points[:split+1],tolerance)[:-1] + simplify(points[split:],tolerance)
    return [a,b]


def simplify_closed(path):
    split = max(range(1,len(path)-1), key=lambda i:math.dist(path[0],path[i]))
    result = simplify(path[:split+1])[:-1] + simplify(path[split:])
    # A tiny letter counter must remain a closed area, rather than collapsing
    # into a doubled line at the ordinary half-pixel simplification threshold.
    return result if len(set(result[:-1])) >= 3 and abs(area(result)) >= .25 else path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=ROOT/'src/brand/haigao-crest.jpg')
    parser.add_argument('--output', type=Path, default=ROOT/'src/crest-outline.js')
    args = parser.parse_args()
    image = Image.open(args.source).convert('RGB')
    width,height = image.size
    assert (width,height)==(297,295), 'Calibrated for the user-supplied OIP-C.jpg'
    ink = set()
    for y in range(height):
        for x in range(width):
            r,g,b = image.getpixel((x,y))
            if r-(g+b)/2 > INK_THRESHOLD:
                ink.add((x,y))
    # Trace both sides of every visible ink boundary, including the white
    # lettering cut into the red rim. The original 297 x 295 badge supplies the
    # Chinese/English lettering and founding date; no substitute font is used.
    # Discard only isolated JPEG specks, never lettering-sized components.
    clean_ink = set().union(*(group for group in components(ink) if len(group) >= 3))
    main_paths = sorted(contours(clean_ink,width,height),key=lambda path:abs(area(path)),reverse=True)
    paths = [simplify_closed(path) for path in main_paths]
    normalized = [[[round((x-CENTER[0])/SCALE,5),round((CENTER[1]-y)/SCALE,5)] for x,y in path] for path in paths]
    metadata = {'source':'brand/haigao-crest.jpg','sha256':hashlib.sha256(args.source.read_bytes()).hexdigest(),
                'imageSize':[width,height],'center':list(CENTER),'scale':SCALE,
                'inkThreshold':INK_THRESHOLD,'minimumComponentPixels':3,
                'simplificationPixels':.5,'omitted':[],
                'includes':['outer and inner circles','Chinese rim lettering','English rim lettering',
                            'central monogram','1984 founding date'],
                'recommendedParticleCount':2400}
    args.output.write_text('// Traced from the school badge supplied by the user. X points right, Y points up.\n'
        + 'export const crestSource = '+json.dumps(metadata,ensure_ascii=False,separators=(',',':'))+';\n'
        + 'export const crestPaths = '+json.dumps(normalized,separators=(',',':'))+';\n',encoding='utf-8',newline='\n')
    print('Badge paths',len(paths),'vertices',sum(len(path) for path in paths))
    print(args.output)


if __name__=='__main__':
    main()
