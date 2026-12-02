package com.nabloolife.launcher;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;

/** Finds a mod's JavaScript: the user's own mods (app files) first, then the ones that ship inside the launcher (www/mods). */
final class ModStore {
  private ModStore() {}

  static File dir(Context c) { File d = new File(c.getFilesDir(), "mods"); if (!d.exists()) d.mkdirs(); return d; }

  static String safe(String id) { return id.replaceAll("[^A-Za-z0-9._-]", "_"); }

  static byte[] read(Context c, String id) throws IOException {
    File f = new File(dir(c), safe(id) + ".js");
    if (f.exists()) return readAll(new FileInputStream(f));
    return readAll(c.getAssets().open("public/mods/" + safe(id) + ".js"));
  }

  static void save(Context c, String id, byte[] code) throws IOException {
    try (FileOutputStream o = new FileOutputStream(new File(dir(c), safe(id) + ".js"))) { o.write(code); }
  }

  static boolean delete(Context c, String id) { return new File(dir(c), safe(id) + ".js").delete(); }

  static byte[] readAll(InputStream in) throws IOException {
    try (InputStream i = in) {
      ByteArrayOutputStream o = new ByteArrayOutputStream(Math.max(8192, i.available()));
      byte[] b = new byte[65536];
      int n;
      while ((n = i.read(b)) > 0) o.write(b, 0, n);
      return o.toByteArray();
    }
  }
}
