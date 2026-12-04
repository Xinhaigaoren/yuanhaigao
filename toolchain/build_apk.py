"""Build and verify the offline campus Android app with official SDK tools."""

import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile


def sdk_path(explicit):
    roots = [explicit, os.getenv("ANDROID_HOME"), os.getenv("ANDROID_SDK_ROOT")]
    if os.name == "nt":
        roots.extend([Path.home() / "AppData/Local/Android/Sdk", Path("D:/Andriod/SDK")])
    else:
        roots.extend([Path.home() / "Android/Sdk", Path.home() / "Library/Android/sdk"])
    for root in roots:
        if root and (Path(root) / "build-tools").is_dir():
            return Path(root).resolve()
    raise SystemExit("Specify the Android SDK directory with --sdk.")


def run(arguments):
    subprocess.run([str(arg) for arg in arguments], check=True)


def jdk_program(name):
    executable = name + (".exe" if os.name == "nt" else "")
    if os.getenv("JAVA_HOME"):
        path = Path(os.environ["JAVA_HOME"]) / "bin" / executable
        if path.is_file():
            return str(path)
    found = shutil.which(executable)
    if not found:
        raise SystemExit(f"Set JAVA_HOME to a JDK containing {executable}.")
    return found


def build(args):
    main = args.android.resolve()
    out = args.out.resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    sdk = sdk_path(args.sdk)
    folder = sdk / "build-tools" / args.build_tools
    extension = ".exe" if os.name == "nt" else ""
    aapt = folder / ("aapt2" + extension)
    align = folder / ("zipalign" + extension)
    d8 = folder / "lib/d8.jar"
    signer = folder / "lib/apksigner.jar"
    platform = sdk / "platforms" / ("android-" + args.platform) / "android.jar"
    manifest = main / "AndroidManifest.xml"
    keystore = args.keystore.resolve()
    for file in (aapt, align, d8, signer, platform, manifest, keystore):
        if not file.is_file():
            raise SystemExit(f"Missing file: {file}")
    key_password_env = args.key_password_env or args.password_env
    for key in (args.password_env, key_password_env):
        if key not in os.environ:
            raise SystemExit(f"Set the required password environment variable {key}.")
    java, javac = jdk_program("java"), jdk_program("javac")

    with tempfile.TemporaryDirectory(prefix="campus-apk-", dir=out.parent) as temporary:
        work = Path(temporary)
        generated, classes, dex = (work / item for item in ("generated", "classes", "dex"))
        for directory in (generated, classes, dex):
            directory.mkdir()
        apk = work / "unsigned.apk"
        link = [aapt, "link", "-o", apk, "--manifest", manifest, "-I", platform, "--java", generated]
        resources, assets = main / "res", main / "assets"
        if resources.is_dir():
            compiled = work / "resources.zip"
            run([aapt, "compile", "--dir", resources, "-o", compiled])
            link.append(compiled)
        if assets.is_dir():
            link.extend(["-A", assets])
        run(link)
        sources = sorted((main / "java").rglob("*.java")) + sorted(generated.rglob("*.java"))
        if not sources:
            raise SystemExit("The Android app has no Java sources.")
        run([javac, "--release", "8", "-encoding", "UTF-8", "-classpath", platform, "-d", classes, *sources])
        jar = work / "app.jar"
        with zipfile.ZipFile(jar, "w", compression=zipfile.ZIP_DEFLATED) as output:
            for cls in sorted(classes.rglob("*.class")):
                output.write(cls, cls.relative_to(classes).as_posix())
        run([java, "-cp", d8, "com.android.tools.r8.D8", "--release", "--lib", platform,
             "--min-api", str(args.min_api), "--output", dex, jar])
        if not (dex / "classes.dex").is_file():
            raise RuntimeError("D8 produced no application DEX.")
        with zipfile.ZipFile(apk, "a", compression=zipfile.ZIP_DEFLATED) as output:
            for file in sorted(dex.glob("classes*.dex")):
                output.write(file, file.name)
        aligned, signed = work / "aligned.apk", work / "signed.apk"
        run([align, "-f", "-P", "16", "4", apk, aligned])
        run([java, "-jar", signer, "sign", "--ks", keystore, "--ks-key-alias", args.alias,
             "--ks-pass", "env:" + args.password_env, "--key-pass", "env:" + key_password_env,
             "--v1-signing-enabled", "true", "--v2-signing-enabled", "true",
             "--v3-signing-enabled", "true", "--v4-signing-enabled", "false",
             "--out", signed, aligned])
        run([align, "-c", "-P", "16", "4", signed])
        # Cover a v1-only API in verification as well as the declared Android versions.
        run([java, "-jar", signer, "verify", "--min-sdk-version", str(min(args.min_api, 23)),
             "--verbose", "--print-certs", signed])
        with zipfile.ZipFile(signed) as checks:
            if checks.testzip() is not None:
                raise RuntimeError("APK ZIP checksum verification failed.")
        os.replace(signed, out)
    print(f"Verified APK: {out} ({out.stat().st_size:,} bytes)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--android", required=True, type=Path, help="Android src/main directory")
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--keystore", required=True, type=Path)
    parser.add_argument("--alias", required=True)
    parser.add_argument("--password-env", required=True)
    parser.add_argument("--key-password-env")
    parser.add_argument("--sdk", type=Path)
    parser.add_argument("--platform", default="36")
    parser.add_argument("--build-tools", default="36.0.0")
    parser.add_argument("--min-api", type=int, default=23, help="DEX minimum API; match the manifest")
    build(parser.parse_args())
