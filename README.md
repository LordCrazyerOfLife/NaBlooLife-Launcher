# NaBlooLife Launcher

An Android app for installing NaBlooLife. It has one screen, **Home**:

- **Pick a branch** of the game. The list shows every branch of `LordCrazyerOfLife/NaBlooLife-Overhaul` that has a built APK;
  `main` (stable) is first.
- **Download & install / Update / Switch to this branch**, **Open**, **Uninstall**.
- Every branch installs as the same app (`com.nabloolife.overhaul`, same signing key), so switching branches keeps your saves.
- Each branch's APK is downloaded once and kept under its own name (`NaBlooLife-<branch>.apk`); "Delete downloaded APKs" clears them.

### Where the APKs come from
The game repo's `Build APK` workflow builds every branch: `main` goes to the release tagged `latest`, any other branch to a
pre-release tagged `branch-<name>` (lowercased; anything but `a-z 0-9 . _ -` becomes `-`). The launcher asks GitHub for the
branches and releases and lists the branches whose release has an APK.

The Mods, Patch, Data, Play and Settings screens were removed. The native plugin and the patcher are still in the build,
unused by the screen, and can be removed later.

## How patching works
`patcher/` is plain Java (no Android classes), so it is tested on a PC and then compiled into the app.

1. Opens the APK as a zip and copies every entry **without recompressing** (a 200 MB APK is rewritten in a few seconds), keeping stored files 4-byte aligned like zipalign.
2. Adds each mod as `assets/public/mods/NAME.js` and a `<script src="/mods/NAME.js">` line before `</body>` in `assets/public/game.html`.
3. Renames the package with same-length string swaps inside the binary `AndroidManifest.xml` and `resources.arsc`
   (`com.nabloolife.overhaul` becomes `com.nabloolife.overhaux`; class names are left alone).
4. Signs with apksig (v1 + v2 + v3). The key is `android-overlay/assets/launcher-patch.p12`, so a later patch can update an earlier patched app.

Tested on the real game APK: the result verifies under v1, v2 and v3, `unzip -t` is clean, no stored entry is misaligned, the manifest shows the new package
with `com.nabloolife.overhaul.MainActivity` intact, `game.html` carries the script tags, and the mods are present.
Run it yourself on a PC: `npm run patcher:build`, then
`java -cp patcher/build/classes:patcher/lib/apksig-8.5.2.jar com.nabloolife.launcher.patch.PatchTool in.apk out.apk keystore.p12 password alias mod1.js mod2.js`.

## Layout
```
www/                 the screens (plain HTML/CSS/JS) + bundled mods (www/mods) + catalog.json
android-overlay/     the native half: LauncherPlugin (download, patch, install, launch), PlayerActivity (mods player), ModStore,
                     manifest + gradle changes (apply.py), file paths, the patch signing key
patcher/             the APK patcher (plain Java) and the apksig jar
tools/ui-test.js     runs the screens against a fake plugin (node tools/ui-test.js)
tools/make-icons.py  the app icon
.github/workflows/   builds the app (Capacitor + Gradle), signs it, publishes it to the "latest" release
```

## Build
Push to a GitHub repo. The workflow compiles the patcher, runs the screen tests, creates the Android project (`cap add android`),
applies `android-overlay/apply.py`, builds, signs and uploads `NaBlooLife-Launcher.apk` as an artifact and to the `latest` release.
If the repo has the secrets `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD` (same as the game repo) the app is signed with that key;
otherwise with a throw-away key (it works, but an update then needs an uninstall first).

## The game's files (Data tab)
The file-storage build of the game keeps its data as plain files in its own private folder:
`config/KEY.json` (one per setting, exactly the value the game wrote; `modloader-enabled` holds which packs are on) and
`saves/ID.json` (one per saved life). The game shares them through a content provider, `content://PACKAGE.nbl/...`, guarded by the
permission `PACKAGE.FILES`. Android asks you once: "Allow NaBlooLife Launcher to manage NaBlooLife saves and settings?". No storage
permission is involved and no other app can read the files. When both the normal game and the patched copy are installed, the Data tab
lets you pick which one to manage (the patcher renames the provider and its permission too, so each copy is separate).
The launcher edits the files in the game's own formats (`modloader-enabled`, `modloader-custom-sources` with base64 UTF-8 code,
`bitlifepp-lives-index`) and always reads a file before changing it, so nothing the game or you changed meanwhile is lost.
Backups go to the launcher's own folder (`Android/data/com.nabloolife.launcher/files/backups/`). Change things while the game is closed.
`tools/gen-packs.mjs ../NaBlooLife-Overhaul` rebuilds `www/packs.json` (the list of packs and game mods) from the game's source.

## Things to know
- Installing needs the "Install unknown apps" permission for the launcher. The first install asks for it and opens the settings screen.
- The patched copy is a separate app. Its saves are separate from the normal game, from the Play tab, and from the browser.
- Turning "Install next to the normal game" off keeps the original package name: Android then refuses the install until the normal game is uninstalled
  (which erases its saves), because the signing key differs.
- The Play tab loads the game from its website (default `https://www.nabloolife.com/game.html`), so it needs the internet.
- Mods run with full access to the game. Only add ones you trust.
- The native code has been type-checked against the Android 13 libraries and Capacitor 6, but only runs on a phone. The first CI run is the first real build.
