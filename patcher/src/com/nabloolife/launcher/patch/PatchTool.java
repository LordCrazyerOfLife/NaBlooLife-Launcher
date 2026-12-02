package com.nabloolife.launcher.patch;

import java.io.File;
import java.io.FileInputStream;
import java.nio.file.Files;
import java.security.KeyStore;

/** Command line: java PatchTool in.apk out.apk keystore.p12 storepass alias [--keep-package] mod1.js mod2.js ... */
public final class PatchTool {
  public static void main(String[] a) throws Exception {
    if (a.length < 5) { System.err.println("usage: PatchTool in.apk out.apk keystore.p12 password alias [--keep-package] [mods.js...]"); System.exit(2); }
    KeyStore ks = KeyStore.getInstance("PKCS12");
    try (FileInputStream f = new FileInputStream(a[2])) { ks.load(f, a[3].toCharArray()); }
    ApkPatcher.Options o = new ApkPatcher.Options();
    o.progress = (w, p) -> System.out.println(String.format("%3d%%  %s", p, w));
    for (int i = 5; i < a.length; i++) {
      if (a[i].equals("--keep-package")) { o.renamePackage = false; continue; }
      File f = new File(a[i]);
      String id = f.getName().replaceFirst("\\.js$", "");
      o.mods.add(new ApkPatcher.Mod(id, id, Files.readAllBytes(f.toPath())));
    }
    ApkPatcher.Result r = ApkPatcher.patch(new File(a[0]), new File(a[1]), ks, a[4], a[3].toCharArray(), o);
    System.out.println("package " + r.originalPackage + " -> " + r.finalPackage + " (renamed=" + r.renamed + "), minSdk " + r.minSdk + ", mods " + r.modsAdded);
  }
}
