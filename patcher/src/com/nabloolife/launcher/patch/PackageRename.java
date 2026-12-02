package com.nabloolife.launcher.patch;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Gives a copy of an app a different package name so it can be installed next to the original.
 * It only swaps strings for ones of the SAME length, in place, so no offsets inside the binary files change:
 *  - in the binary AndroidManifest.xml: the package name and the few names derived from it (provider authorities, a permission);
 *  - in resources.arsc: the package name field.
 * Class names (com.example.MainActivity) are separate strings and are left alone.
 */
public final class PackageRename {
  private PackageRename() {}

  /** Names AGP builds from the application id. */
  static final String[] SUFFIXES = { "", ".fileprovider", ".androidx-startup", ".DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION", ".nbl", ".FILES" };   // .nbl / .FILES: the game's file provider and its permission

  /** Same length as {@code pkg}, valid, and different. */
  public static String renamed(String pkg) {
    char last = pkg.charAt(pkg.length() - 1);
    return pkg.substring(0, pkg.length() - 1) + (last == 'x' ? 'y' : 'x');
  }

  // ---- binary XML string pool ----------------------------------------------------------------------------------------

  /** All strings of a binary AndroidManifest.xml (for tests and detection). */
  public static List<String> manifestStrings(byte[] axml) {
    List<String> out = new ArrayList<>();
    walkPool(axml.clone(), null, null, out);
    return out;
  }

  /** Replaces matching strings in place; returns how many were changed. */
  public static int renameManifest(byte[] axml, String oldPkg, String newPkg) {
    if (oldPkg.length() != newPkg.length()) throw new IllegalArgumentException("names must have the same length");
    return walkPool(axml, oldPkg, newPkg, null);
  }

  private static int walkPool(byte[] a, String oldPkg, String newPkg, List<String> collect) {
    ByteBuffer b = ByteBuffer.wrap(a).order(ByteOrder.LITTLE_ENDIAN);
    if ((b.getShort(0) & 0xFFFF) != 0x0003) throw new IllegalArgumentException("not a binary XML file");
    int pool = (b.getShort(2) & 0xFFFF);                 // header size of the file chunk (8)
    if ((b.getShort(pool) & 0xFFFF) != 0x0001) throw new IllegalArgumentException("string pool not found");
    int headerSize = b.getShort(pool + 2) & 0xFFFF;
    int count = b.getInt(pool + 8);
    int flags = b.getInt(pool + 16);
    int stringsStart = b.getInt(pool + 20);
    boolean utf8 = (flags & 0x100) != 0;
    int offsetsAt = pool + headerSize, base = pool + stringsStart;
    int changed = 0;
    for (int i = 0; i < count; i++) {
      int p = base + b.getInt(offsetsAt + i * 4);
      String s;
      int dataAt, units;
      if (utf8) {
        int c = a[p] & 0xFF; p += (c & 0x80) != 0 ? 2 : 1;                 // length in characters (skip)
        int bl = a[p] & 0xFF;
        if ((bl & 0x80) != 0) { bl = ((bl & 0x7F) << 8) | (a[p + 1] & 0xFF); p += 2; } else p += 1;
        dataAt = p; units = bl;
        s = new String(a, dataAt, units, StandardCharsets.UTF_8);
      } else {
        int c = b.getShort(p) & 0xFFFF;
        if ((c & 0x8000) != 0) { c = ((c & 0x7FFF) << 16) | (b.getShort(p + 2) & 0xFFFF); p += 4; } else p += 2;
        dataAt = p; units = c;
        s = new String(a, dataAt, units * 2, StandardCharsets.UTF_16LE);
      }
      if (collect != null) collect.add(s);
      if (oldPkg != null) {
        for (String suf : SUFFIXES) {
          if (s.equals(oldPkg + suf)) {
            byte[] repl = (newPkg + suf).getBytes(utf8 ? StandardCharsets.UTF_8 : StandardCharsets.UTF_16LE);
            if (repl.length == (utf8 ? units : units * 2)) { System.arraycopy(repl, 0, a, dataAt, repl.length); changed++; }
            break;
          }
        }
      }
    }
    return changed;
  }

  // ---- resources.arsc ------------------------------------------------------------------------------------------------

  /** The package name stored in resources.arsc, or null. */
  public static String arscPackage(byte[] arsc) {
    int[] at = arscPackageChunk(arsc);
    return at == null ? null : readName(arsc, at[0] + 12);
  }

  public static boolean renameArsc(byte[] arsc, String oldPkg, String newPkg) {
    if (oldPkg.length() != newPkg.length()) throw new IllegalArgumentException("names must have the same length");
    boolean any = false;
    ByteBuffer b = ByteBuffer.wrap(arsc).order(ByteOrder.LITTLE_ENDIAN);
    int p = b.getShort(2) & 0xFFFF;
    while (p + 8 <= arsc.length) {
      int type = b.getShort(p) & 0xFFFF, size = b.getInt(p + 4);
      if (type == 0x0200 && oldPkg.equals(readName(arsc, p + 12))) {
        byte[] n = newPkg.getBytes(StandardCharsets.UTF_16LE);
        System.arraycopy(n, 0, arsc, p + 12, n.length);
        any = true;
      }
      if (size <= 0) break;
      p += size;
    }
    return any;
  }

  private static int[] arscPackageChunk(byte[] arsc) {
    ByteBuffer b = ByteBuffer.wrap(arsc).order(ByteOrder.LITTLE_ENDIAN);
    if ((b.getShort(0) & 0xFFFF) != 0x0002) return null;
    int p = b.getShort(2) & 0xFFFF;
    while (p + 8 <= arsc.length) {
      int type = b.getShort(p) & 0xFFFF, size = b.getInt(p + 4);
      if (type == 0x0200) return new int[] { p };
      if (size <= 0) break;
      p += size;
    }
    return null;
  }

  private static String readName(byte[] a, int at) {
    int n = 0;
    while (n < 128 && (a[at + n * 2] != 0 || a[at + n * 2 + 1] != 0)) n++;
    return new String(a, at, n * 2, StandardCharsets.UTF_16LE);
  }
}
