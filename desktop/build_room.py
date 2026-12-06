"""Build the Java 8 compatible LAN host with a JDK 9+ and package its private web root."""
import argparse
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED


DESKTOP = Path(__file__).resolve().parent
PACKAGE = Path('cn/yuanhaigao/campus')
SHARED = Path('android/app/src/main/java') / PACKAGE
ROOM_CLASSES = ['CampusDoorIds.java', 'CampusGroundData.java', 'FireworkGround.java',
                'RoomFireworks.java', 'LanRoomServer.java', 'RoomSnowStore.java', 'RoomState.java']


def build(out, assets):
    out.parent.mkdir(parents=True, exist_ok=True)
    sources = sorted((DESKTOP / 'src').rglob('*.java'))
    sources += [DESKTOP.parent / SHARED / name for name in ROOM_CLASSES]
    with TemporaryDirectory(prefix='campus-room-', dir=out.parent) as temp:
        work=Path(temp)
        classes=work/'classes'
        classes.mkdir()
        subprocess.run(['javac', '--release', '8', '-encoding', 'UTF-8', '-d', str(classes),
                        *map(str,sources)],check=True)
        jar=work/'YuanHaiGao_Room.jar'
        with ZipFile(jar,'w',compression=ZIP_DEFLATED) as package:
            package.writestr('META-INF/MANIFEST.MF',
                'Manifest-Version: 1.0\r\nMain-Class: cn.yuanhaigao.campus.DesktopRoom\r\n\r\n')
            for file in sorted(classes.rglob('*.class')):
                package.write(file,file.relative_to(classes).as_posix())
        with ZipFile(work/'room.zip','w',compression=ZIP_DEFLATED,compresslevel=7) as package:
            package.write(jar,jar.name)
            for name in ['Start_Room.cmd','README.md']:
                package.write(DESKTOP/name, name)
            if assets.is_file():
                package.write(assets,'YuanHaiGao_Explore.html')
            else:
                for item in ['index.html','campus.glb','student.glb']:
                    package.write(assets/item,'web/'+item)
        (work/'room.zip').replace(out)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--web', type=Path, required=True,
                        help='Android game assets directory or the standalone HTML file')
    args=parser.parse_args()
    build(args.output.resolve(), args.web.resolve())
