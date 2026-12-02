package com.nabloolife.launcher.patch;

import com.android.apksig.ApkSigner;
import com.android.apksig.apk.ApkUtils;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Makes a copy of the NaBlooLife APK with mods baked in:
 *  1. every mod is added to the app's web files (assets/public/mods/NAME.js) and loaded by a script tag in game.html;
 *  2. optionally the package name is changed (same length) so the copy installs next to the official app;
 *  3. the APK is signed again (v1 + v2 + v3) with the launcher's own key.
 * Plain Java (no Android classes) so it runs on a PC too.
 */
public final class ApkPatcher {
  private ApkPatcher() {}

  public static final class Mod {
    public final String id, name;
    public final byte[] code;
    public Mod(String id, String name, byte[] code) { this.id = id; this.name = name; this.code = code; }
  }

  public interface Progress { void step(String what, int percent); }

  public static final class Options {
    public List<Mod> mods = new ArrayList<>();
    public boolean renamePackage = true;
    public String htmlEntry = "assets/public/game.html";
    public String modsDir = "assets/public/mods/";
    public Progress progress = (w, p) -> {};
  }

  public static final class Result {
    public String originalPackage, finalPackage;
    public int minSdk, modsAdded;
    public boolean renamed;
  }

  private static final String MARK_BEGIN = "<!-- nabloolife-launcher:mods -->", MARK_END = "<!-- /nabloolife-launcher:mods -->";

  public static Result patch(File inApk, File outApk, KeyStore ks, String alias, char[] keyPass, Options o) throws Exception {
    File unsigned = new File(outApk.getPath() + ".unsigned");
    Result r = new Result();
    o.progress.step("Reading the APK", 2);
    byte[] manifest;
    try (RandomAccessFile in = new RandomAccessFile(inApk, "r")) {
      List<RawZip.Entry> entries = RawZip.readCentral(in);
      RawZip.Entry mEntry = find(entries, "AndroidManifest.xml"), aEntry = find(entries, "resources.arsc"), hEntry = find(entries, o.htmlEntry);
      if (mEntry == null || aEntry == null) throw new IOException("This does not look like an Android app (no manifest or resources).");
      if (hEntry == null) throw new IOException("Could not find " + o.htmlEntry + " in this APK. Is it the NaBlooLife game?");

      manifest = RawZip.read(in, mEntry);
      byte[] arsc = RawZip.read(in, aEntry);
      r.originalPackage = PackageRename.arscPackage(arsc);
      r.finalPackage = r.originalPackage;
      if (o.renamePackage && r.originalPackage != null) {
        String np = PackageRename.renamed(r.originalPackage);
        int n = PackageRename.renameManifest(manifest, r.originalPackage, np);
        boolean a = PackageRename.renameArsc(arsc, r.originalPackage, np);
        if (n == 0 || !a) throw new IOException("Could not change the package name (manifest strings changed: " + n + ", resources: " + a + ").");
        r.finalPackage = np; r.renamed = true;
      }
      String html = new String(RawZip.read(in, hEntry), StandardCharsets.UTF_8);
      html = inject(html, o.mods);

      // the new content, replacing originals of the same name
      Set<String> replaced = new HashSet<>();
      replaced.add("AndroidManifest.xml"); replaced.add("resources.arsc"); replaced.add(o.htmlEntry);
      for (Mod m : o.mods) replaced.add(o.modsDir + safe(m.id) + ".js");
      replaced.add(o.modsDir + "index.json");

      o.progress.step("Writing the patched APK", 5);
      try (RawZip.Writer w = new RawZip.Writer(unsigned)) {
        int i = 0, total = entries.size();
        for (RawZip.Entry e : entries) {
          i++;
          if (i % 500 == 0) o.progress.step("Writing the patched APK", 5 + (int) (70L * i / total));
          if (dropped(e.name) || replaced.contains(e.name)) continue;
          w.copy(in, e);
        }
        w.add(mEntry, "AndroidManifest.xml", manifest, mEntry.method == RawZip.STORED);
        w.add(aEntry, "resources.arsc", arsc, true);                         // must stay uncompressed + aligned
        w.add(hEntry, o.htmlEntry, html.getBytes(StandardCharsets.UTF_8), false);
        StringBuilder idx = new StringBuilder("{\"patched\":true,\"mods\":[");
        boolean first = true;
        for (Mod m : o.mods) {
          w.add(hEntry, o.modsDir + safe(m.id) + ".js", m.code, false);
          idx.append(first ? "" : ",").append("{\"id\":\"").append(safe(m.id)).append("\",\"name\":\"").append(m.name.replace("\\", "\\\\").replace("\"", "\\\"")).append("\"}");
          first = false; r.modsAdded++;
        }
        idx.append("]}");
        w.add(hEntry, o.modsDir + "index.json", idx.toString().getBytes(StandardCharsets.UTF_8), false);
        w.finish();
      }
    }

    o.progress.step("Signing", 80);
    PrivateKey key = (PrivateKey) ks.getKey(alias, keyPass);
    X509Certificate cert = (X509Certificate) ks.getCertificate(alias);
    if (key == null || cert == null) throw new IOException("The signing key was not found.");
    r.minSdk = ApkUtils.getMinSdkVersionFromBinaryAndroidManifest(ByteBuffer.wrap(manifest).order(ByteOrder.LITTLE_ENDIAN));
    ApkSigner.SignerConfig sc = new ApkSigner.SignerConfig.Builder("nabloolife", key, Collections.singletonList(cert)).build();
    if (outApk.exists() && !outApk.delete()) throw new IOException("Could not replace " + outApk);
    new ApkSigner.Builder(Collections.singletonList(sc))
        .setInputApk(unsigned).setOutputApk(outApk)
        .setMinSdkVersion(r.minSdk)
        .setV1SigningEnabled(true).setV2SigningEnabled(true).setV3SigningEnabled(true)
        .setCreatedBy("NaBlooLife Launcher")
        .build().sign();
    unsigned.delete();
    o.progress.step("Done", 100);
    return r;
  }

  private static RawZip.Entry find(List<RawZip.Entry> l, String name) {
    for (RawZip.Entry e : l) if (e.name.equals(name)) return e;
    return null;
  }

  /** Old signature files; the signer writes new ones. */
  private static boolean dropped(String n) {
    if (!n.startsWith("META-INF/")) return false;
    String u = n.toUpperCase();
    return u.equals("META-INF/MANIFEST.MF") || u.endsWith(".SF") || u.endsWith(".RSA") || u.endsWith(".DSA") || u.endsWith(".EC");
  }

  static String safe(String id) { return id.replaceAll("[^A-Za-z0-9._-]", "_"); }

  static String inject(String html, List<Mod> mods) {
    int a = html.indexOf(MARK_BEGIN);
    if (a >= 0) { int b = html.indexOf(MARK_END, a); if (b > a) html = html.substring(0, a) + html.substring(b + MARK_END.length()); }
    if (mods.isEmpty()) return html;
    StringBuilder s = new StringBuilder("\n").append(MARK_BEGIN).append("\n");
    for (Mod m : mods) s.append("<script src=\"/mods/").append(safe(m.id)).append(".js\"></script>\n");
    s.append(MARK_END).append("\n");
    int at = html.toLowerCase().lastIndexOf("</body>");
    return at < 0 ? html + s : html.substring(0, at) + s + html.substring(at);
  }
}
