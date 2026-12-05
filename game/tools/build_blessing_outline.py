"""Export deterministic glyph outlines for the good-luck firework. Requires fontTools.

The installed font is used only while generating paths; no font binary is shipped.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path

from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont

from build_crest_outline import simplify_closed

ROOT = Path(__file__).resolve().parents[1]
TEXT = '前程似锦'


class OutlinePen(BasePen):
    def __init__(self, glyphs):
        super().__init__(glyphs)
        self.paths = []
        self.current = []

    def _moveTo(self, point):
        self.current = [point]

    def _lineTo(self, point):
        self.current.append(point)

    def _qCurveToOne(self, control, end):
        start = self.current[-1]
        distance = math.dist(start,control) + math.dist(control,end)
        steps = max(2,math.ceil(distance/24))
        for i in range(1,steps+1):
            t=i/steps
            self.current.append(tuple((1-t)**2*start[j]+2*(1-t)*t*control[j]+t*t*end[j] for j in range(2)))

    def _curveToOne(self, c1, c2, end):
        start = self.current[-1]
        steps = max(3,math.ceil((math.dist(start,c1)+math.dist(c1,c2)+math.dist(c2,end))/24))
        for i in range(1,steps+1):
            t=i/steps
            self.current.append(tuple((1-t)**3*start[j]+3*(1-t)**2*t*c1[j]+3*(1-t)*t*t*c2[j]+t**3*end[j] for j in range(2)))

    def _closePath(self):
        if len(self.current) > 2:
            if self.current[0] != self.current[-1]:
                self.current.append(self.current[0])
            self.paths.append(simplify_closed(self.current))
        self.current=[]

    def _endPath(self):
        self._closePath()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--font',type=Path,default=Path('C:/Windows/Fonts/simhei.ttf'))
    parser.add_argument('--output',type=Path,default=ROOT/'src/blessing-outline.js')
    args=parser.parse_args()
    font=TTFont(args.font)
    glyphs=font.getGlyphSet()
    cmap=font.getBestCmap()
    em=font['head'].unitsPerEm
    all_paths=[]
    for index,char in enumerate(TEXT):
        pen=OutlinePen(glyphs)
        glyphs[cmap[ord(char)]].draw(pen)
        xs=[x for path in pen.paths for x,y in path]
        ys=[y for path in pen.paths for x,y in path]
        center=((min(xs)+max(xs))/2,(min(ys)+max(ys))/2)
        # Two balanced rows keep each character large enough to read in a burst.
        cx=(-.56 if index%2==0 else .56)
        cy=(.56 if index<2 else -.56)
        for path in pen.paths:
            all_paths.append([[round((x-center[0])/em+cx,5),round((y-center[1])/em+cy,5)] for x,y in path])
    metadata={'text':TEXT,'layout':'2x2','fontFamily':'SimHei','fontSha256':hashlib.sha256(args.font.read_bytes()).hexdigest(),
              'fontBinaryIncluded':False,'recommendedParticleCount':1400}
    args.output.write_text('// Generated glyph outlines. X points right, Y points up.\n'
        +'export const blessingSource = '+json.dumps(metadata,ensure_ascii=False,separators=(',',':'))+';\n'
        +'export const blessingPaths = '+json.dumps(all_paths,separators=(',',':'))+';\n',encoding='utf-8',newline='\n')
    print('Blessing paths',len(all_paths),'vertices',sum(len(path) for path in all_paths))
    print(args.output)


if __name__=='__main__':
    main()
