"""Regenerate the room server's outdoor placement geometry from the campus collision model."""
from pathlib import Path
import json
import struct
import zlib

game = Path(__file__).resolve().parents[1]
root = game if (game / "android").is_dir() else game.parent
world = json.loads((game / "colliders.json").read_text(encoding="utf-8"))
binary = bytearray()


def polygon(points):
    binary.extend(struct.pack(">H", len(points)))
    for x, z in points:
        binary.extend(struct.pack(">ff", x, z))


bounds = world["bounds"]
binary.extend(struct.pack(">ffff", *(bounds[k] for k in ("minX", "maxX", "minZ", "maxZ"))))
indoors = [world["indoor"], *(r for r in world["interior"] if r.get("extendsIndoor"))]
binary.extend(struct.pack(">H", len(indoors)))
for region in indoors:
    polygon(region["polygon"])
surfaces = [s for s in world["surfaces"] if "floor" not in s and s["id"] != "surrounding_ground"]
binary.extend(struct.pack(">H", len(surfaces)))
for surface in surfaces:
    polygon(surface["polygon"])
    slope = surface.get("slope")
    if slope is None:
        binary.extend(struct.pack(">Bf", 0, surface["y"]))
    else:
        binary.extend(struct.pack(">Bffffff", 1, *slope["from"], *slope["to"], slope["fromY"], slope["toY"]))

obstacles = [o for o in world["obstacles"] if not o.get("ceilingOnly")]
binary.extend(struct.pack(">H", len(obstacles)))
for obstacle in obstacles:
    polygon(obstacle["polygon"])
    binary.extend(struct.pack(">ff", obstacle["minY"], obstacle["maxY"]))

data = zlib.compress(binary, 9).hex()
parts = [data[i:i+2000] for i in range(0, len(data), 2000)]
source = """package cn.yuanhaigao.campus;

/** Derived from the game's collision polygons by game/tools/generate_firework_ground.py. */
final class CampusGroundData {
    private CampusGroundData() {}
    static final String[] DEFLATED_HEX = {
"""
source += ",\n".join('        "' + part + '"' for part in parts) + "\n    };\n}\n"
target = root / "android/app/src/main/java/cn/yuanhaigao/campus/CampusGroundData.java"
target.write_text(source, encoding="ascii", newline="\n")
print(f"{len(surfaces)} outdoor surfaces, {len(obstacles)} solid obstacles, {len(data)//2:,} compressed bytes")
