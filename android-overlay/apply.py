#!/usr/bin/env python3
"""Run from the launcher folder after `npx cap add android`: puts the native half of the launcher into the generated Android project."""
import os, re, shutil, sys

root = os.path.dirname(os.path.abspath(__file__))
proj = os.path.join(os.path.dirname(root), "android")
app = os.path.join(proj, "app")
main = os.path.join(app, "src", "main")
pkg_dir = os.path.join(main, "java", "com", "nabloolife", "launcher")
assert os.path.isdir(app), "run `npx cap add android` first"

# 1. Java: the plugin, the player, the mod store and the (plain Java) patcher
os.makedirs(pkg_dir, exist_ok=True)
for f in os.listdir(os.path.join(root, "java", "com", "nabloolife", "launcher")):
    shutil.copy(os.path.join(root, "java", "com", "nabloolife", "launcher", f), pkg_dir)
patch_dst = os.path.join(pkg_dir, "patch"); os.makedirs(patch_dst, exist_ok=True)
patch_src = os.path.join(os.path.dirname(root), "patcher", "src", "com", "nabloolife", "launcher", "patch")
for f in os.listdir(patch_src):
    if f != "PatchTool.java":                      # command line tool is for PCs
        shutil.copy(os.path.join(patch_src, f), patch_dst)

# 2. file provider paths + the signing key
shutil.copy(os.path.join(root, "res", "xml", "file_paths.xml"), os.path.join(main, "res", "xml", "file_paths.xml"))
os.makedirs(os.path.join(main, "assets"), exist_ok=True)
shutil.copy(os.path.join(root, "assets", "launcher-patch.p12"), os.path.join(main, "assets", "launcher-patch.p12"))

# 3. manifest
mp = os.path.join(main, "AndroidManifest.xml")
m = open(mp, encoding="utf-8").read()
perms = """
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
    <uses-permission android:name="com.nabloolife.overhaul.FILES" />
    <uses-permission android:name="com.nabloolife.overhaux.FILES" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <uses-feature android:name="android.hardware.microphone" android:required="false" />
    <queries>
        <package android:name="com.nabloolife.overhaul" />
        <package android:name="com.nabloolife.overhaux" />
    </queries>
"""
if "REQUEST_INSTALL_PACKAGES" not in m:
    m = m.replace("<application", perms + "\n    <application", 1)
act = """
        <activity
            android:name=".PlayerActivity"
            android:exported="false"
            android:configChanges="orientation|screenSize|keyboardHidden|smallestScreenSize|screenLayout|uiMode|density"
            android:theme="@android:style/Theme.DeviceDefault.NoActionBar.Fullscreen" />
"""
if ".PlayerActivity" not in m:
    m = m.replace("</application>", act + "    </application>", 1)
open(mp, "w", encoding="utf-8").write(m)

# 4. gradle: the signing library
gp = os.path.join(app, "build.gradle")
g = open(gp, encoding="utf-8").read()
if "apksig" not in g:
    g = re.sub(r"dependencies\s*\{", "dependencies {\n    implementation 'com.android.tools.build:apksig:8.5.2'", g, count=1)
open(gp, "w", encoding="utf-8").write(g)
print("overlay applied")
