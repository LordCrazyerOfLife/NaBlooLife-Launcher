package com.nabloolife.launcher;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * The game's settings and saves as plain files (plain Java, no Android classes, so it is tested on a PC).
 *   root/config/KEY.json    one file per localStorage key (the value exactly as the game wrote it)
 *   root/saves/ID.json      one file per IndexedDB record (see storage-shim.js)
 * Names are percent-encoded, so any key or id is safe. Writes go to a temporary file first and are renamed, so a crash or a
 * pulled battery never leaves half a file.
 */
public final class NblStorage {
  private File root;

  public NblStorage(File root) { setRoot(root); }

  public synchronized void setRoot(File r) {
    this.root = r;
    new File(r, "config").mkdirs();
    new File(r, "saves").mkdirs();
    File readme = new File(r, "README.txt");
    if (!readme.exists()) {
      try {
        write(readme, ("NaBlooLife keeps its data here.\n\n"
            + "config/   one file per setting (mods that are on, content packs, options). The NaBlooLife Launcher edits these.\n"
            + "saves/    one file per saved life. Copy this folder to back everything up.\n\n"
            + "Edit files only while the game is closed.\n").getBytes(StandardCharsets.UTF_8));
      } catch (IOException ignored) {}
    }
  }

  public synchronized File root() { return root; }

  // ---- names ------------------------------------------------------------------------------------------------------------
  static String enc(String s) {
    StringBuilder b = new StringBuilder();
    for (byte x : s.getBytes(StandardCharsets.UTF_8)) {
      int c = x & 0xFF;
      if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_') b.append((char) c);
      else b.append('%').append(Character.toUpperCase(Character.forDigit(c >> 4, 16))).append(Character.toUpperCase(Character.forDigit(c & 15, 16)));
    }
    return b.length() == 0 ? "%00" : b.toString();
  }

  static String dec(String s) {
    ByteArrayOutputStream o = new ByteArrayOutputStream();
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c == '%' && i + 2 < s.length()) { o.write(Integer.parseInt(s.substring(i + 1, i + 3), 16)); i += 2; }
      else o.write((byte) c);
    }
    String r = new String(o.toByteArray(), StandardCharsets.UTF_8);
    return r.equals("\u0000") ? "" : r;
  }

  private File cfg(String key) { return new File(new File(root, "config"), enc(key) + ".json"); }
  private File sav(String id) { return new File(new File(root, "saves"), enc(id) + ".json"); }

  // ---- files -----------------------------------------------------------------------------------------------------------
  static byte[] read(File f) throws IOException {
    try (InputStream in = new FileInputStream(f)) {
      ByteArrayOutputStream o = new ByteArrayOutputStream((int) Math.max(1024, f.length()));
      byte[] b = new byte[65536]; int n;
      while ((n = in.read(b)) > 0) o.write(b, 0, n);
      return o.toByteArray();
    }
  }

  static void write(File f, byte[] data) throws IOException {
    File dir = f.getParentFile();
    if (dir != null && !dir.exists()) dir.mkdirs();
    File tmp = new File(dir, "." + f.getName() + ".tmp");
    try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(data); o.getFD().sync(); }
    if (!tmp.renameTo(f)) { f.delete(); if (!tmp.renameTo(f)) throw new IOException("could not replace " + f); }
  }

  private static String text(File f) { try { return f.exists() ? new String(read(f), StandardCharsets.UTF_8) : null; } catch (IOException e) { return null; } }

  private static File[] list(File dir) {
    File[] fs = dir.listFiles((d, n) -> n.endsWith(".json") && !n.startsWith("."));
    if (fs == null) return new File[0];
    Arrays.sort(fs);
    return fs;
  }

  // ---- settings (localStorage) -------------------------------------------------------------------------------------------
  public synchronized String getItem(String key) { return text(cfg(key)); }

  public synchronized void setItem(String key, String value) {
    try { write(cfg(key), value.getBytes(StandardCharsets.UTF_8)); } catch (IOException e) { throw new RuntimeException(e); }
  }

  public synchronized void removeItem(String key) { cfg(key).delete(); }

  public synchronized List<String> keys() {
    List<String> out = new ArrayList<>();
    for (File f : list(new File(root, "config"))) { String n = f.getName(); out.add(dec(n.substring(0, n.length() - 5))); }
    return out;
  }

  public synchronized void clearConfig() { for (File f : list(new File(root, "config"))) f.delete(); }

  // ---- saves (IndexedDB "lives") -----------------------------------------------------------------------------------------
  public synchronized void livePut(String id, String json) {
    try { write(sav(id), json.getBytes(StandardCharsets.UTF_8)); } catch (IOException e) { throw new RuntimeException(e); }
  }

  public synchronized String liveGet(String id) { return text(sav(id)); }

  public synchronized void liveDelete(String id) { sav(id).delete(); }

  public synchronized void liveClear() { for (File f : list(new File(root, "saves"))) f.delete(); }

  /** Every save file as a JSON array of strings (each string is one file's text). */
  public synchronized String liveAllJson() {
    StringBuilder b = new StringBuilder("[");
    boolean first = true;
    for (File f : list(new File(root, "saves"))) {
      String t = text(f);
      if (t == null) continue;
      b.append(first ? "" : ",").append(quote(t));
      first = false;
    }
    return b.append("]").toString();
  }

  public synchronized String keysJson() {
    StringBuilder b = new StringBuilder("[");
    boolean first = true;
    for (String k : keys()) { b.append(first ? "" : ",").append(quote(k)); first = false; }
    return b.append("]").toString();
  }

  static String quote(String s) {
    StringBuilder b = new StringBuilder("\"");
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      switch (c) {
        case '"': b.append("\\\""); break;
        case '\\': b.append("\\\\"); break;
        case '\n': b.append("\\n"); break;
        case '\r': b.append("\\r"); break;
        case '\t': b.append("\\t"); break;
        case '\b': b.append("\\b"); break;
        case '\f': b.append("\\f"); break;
        default: if (c < 0x20 || c == 0x2028 || c == 0x2029) b.append(String.format("\\u%04x", (int) c)); else b.append(c);
      }
    }
    return b.append('"').toString();
  }

  // ---- moving between folders --------------------------------------------------------------------------------------------
  /** Copies config/ and saves/ files from another root into this one, never overwriting a file that is already here. Returns the count. */
  public synchronized int importFrom(File other) {
    int n = 0;
    for (String sub : new String[] { "config", "saves" }) {
      for (File f : list(new File(other, sub))) {
        File dst = new File(new File(root, sub), f.getName());
        if (dst.exists()) continue;
        try { write(dst, read(f)); n++; } catch (IOException ignored) {}
      }
    }
    return n;
  }

  // ---- for the launcher: sizes, previews and backups ---------------------------------------------------------------------
  public static final class Info {
    public String name; public long size, modified; public String head;
  }

  private List<Info> info(File dir, int headBytes) {
    List<Info> out = new ArrayList<>();
    for (File f : list(dir)) {
      Info i = new Info();
      String n = f.getName();
      i.name = dec(n.substring(0, n.length() - 5)); i.size = f.length(); i.modified = f.lastModified();
      if (headBytes > 0) {
        try (InputStream in = new FileInputStream(f)) {
          byte[] b = new byte[(int) Math.min(headBytes, Math.max(0, f.length()))];
          int got = 0, r;
          while (got < b.length && (r = in.read(b, got, b.length - got)) > 0) got += r;
          i.head = new String(b, 0, got, StandardCharsets.UTF_8);
        } catch (IOException e) { i.head = ""; }
      }
      out.add(i);
    }
    return out;
  }

  public synchronized List<Info> infoConfig() { return info(new File(root, "config"), 0); }

  /** headBytes: how much of the start of each save to include (the start holds the readable "meta"). */
  public synchronized List<Info> infoSaves(int headBytes) { return info(new File(root, "saves"), headBytes); }

  /** Copies config/ and saves/ into backups/STAMP/ and returns STAMP. */
  public synchronized String backup(String stamp) throws IOException {
    File dst = new File(new File(root, "backups"), stamp);
    for (String sub : new String[] { "config", "saves" }) {
      for (File f : list(new File(root, sub))) write(new File(new File(dst, sub), f.getName()), read(f));
    }
    return stamp;
  }
}
