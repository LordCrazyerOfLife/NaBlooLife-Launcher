# NaBlooLife Launcher

An Android app in the style of Aliucord Manager / Morphe Manager, for NaBlooLife:

- **Home**: shows the installed game, checks the `latest` release of the game repo, downloads and installs or updates the APK.
- **Mods**: a list of mods with switches (Strudel, Hydra, NaBlooLife-in-NaBlooLife, Scratch built in; add your own `.js` from a file or a link).
- **Patch**: builds a copy of the game APK with the switched-on mods baked in, renames its package so it installs **next to** the normal game (own saves,
  your normal game untouched), signs it, and opens the installer.
- **Data**: the game's own files (needs the game's file-storage build; you allow access once in a normal Android prompt, no storage permission): switch **content packs and game mods** on or off, add the launcher's mods **into the game**, list, import and delete **saved lives**, back everything up, and open any setting file to edit it.
- **Play**: runs the game inside the launcher with the switched-on mods injected on every start. Nothing to install.
- **Settings**: game repository and tag, game address, an optional extra mod list (`catalog.json`).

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
