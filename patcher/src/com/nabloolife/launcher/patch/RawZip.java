package com.nabloolife.launcher.patch;

import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.zip.CRC32;
import java.util.zip.Deflater;
import java.util.zip.Inflater;

/**
 * A small zip reader/writer that copies entries WITHOUT recompressing them (a 200 MB APK is rewritten in seconds)
 * and keeps stored entries aligned (4 bytes, or 4096 for .so files), the way zipalign would.
 * No ZIP64: fine for APKs under 4 GB with fewer than 65,535 files.
 */
public final class RawZip {
  private RawZip() {}

  public static final int STORED = 0, DEFLATED = 8;

  /** One entry of a zip file's central directory. */
  public static final class Entry {
    public String name;
    public int versionMade, versionNeeded, flags, method, time, date, internalAttr;
    public long externalAttr, crc, csize, usize, localOffset;
  }

  private static long u32(ByteBuffer b, int at) { return b.getInt(at) & 0xFFFFFFFFL; }
  private static int u16(ByteBuffer b, int at) { return b.getShort(at) & 0xFFFF; }

  public static List<Entry> readCentral(RandomAccessFile f) throws IOException {
    long len = f.length();
    int tail = (int) Math.min(len, 65557);
    byte[] t = new byte[tail];
    f.seek(len - tail);
    f.readFully(t);
    int eocd = -1;
    for (int i = tail - 22; i >= 0; i--) {
      if (t[i] == 0x50 && t[i + 1] == 0x4b && t[i + 2] == 0x05 && t[i + 3] == 0x06) { eocd = i; break; }
    }
    if (eocd < 0) throw new IOException("not a zip file (no end record)");
    ByteBuffer e = ByteBuffer.wrap(t).order(ByteOrder.LITTLE_ENDIAN);
    int total = u16(e, eocd + 10);
    long cdSize = u32(e, eocd + 12), cdOff = u32(e, eocd + 16);
    if (total == 0xFFFF || cdSize == 0xFFFFFFFFL || cdOff == 0xFFFFFFFFL) throw new IOException("ZIP64 is not supported");
    byte[] cd = new byte[(int) cdSize];
    f.seek(cdOff);
    f.readFully(cd);
    ByteBuffer b = ByteBuffer.wrap(cd).order(ByteOrder.LITTLE_ENDIAN);
    List<Entry> out = new ArrayList<>(total);
    int p = 0;
    for (int i = 0; i < total; i++) {
      if (b.getInt(p) != 0x02014b50) throw new IOException("bad central directory entry " + i);
      Entry en = new Entry();
      en.versionMade = u16(b, p + 4);
      en.versionNeeded = u16(b, p + 6);
      en.flags = u16(b, p + 8);
      en.method = u16(b, p + 10);
      en.time = u16(b, p + 12);
      en.date = u16(b, p + 14);
      en.crc = u32(b, p + 16);
      en.csize = u32(b, p + 20);
      en.usize = u32(b, p + 24);
      int nameLen = u16(b, p + 28), extraLen = u16(b, p + 30), commentLen = u16(b, p + 32);
      en.internalAttr = u16(b, p + 36);
      en.externalAttr = u32(b, p + 38);
      en.localOffset = u32(b, p + 42);
      en.name = new String(cd, p + 46, nameLen, StandardCharsets.UTF_8);
      out.add(en);
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }

  /** Offset in the file where the entry's (possibly compressed) data starts. */
  public static long dataStart(RandomAccessFile f, Entry e) throws IOException {
    byte[] h = new byte[30];
    f.seek(e.localOffset);
    f.readFully(h);
    ByteBuffer b = ByteBuffer.wrap(h).order(ByteOrder.LITTLE_ENDIAN);
    if (b.getInt(0) != 0x04034b50) throw new IOException("bad local header for " + e.name);
    return e.localOffset + 30 + u16(b, 26) + u16(b, 28);
  }

  /** The entry's content, decompressed. */
  public static byte[] read(RandomAccessFile f, Entry e) throws IOException {
    byte[] raw = new byte[(int) e.csize];
    f.seek(dataStart(f, e));
    f.readFully(raw);
    if (e.method == STORED) return raw;
    if (e.method != DEFLATED) throw new IOException("unsupported compression " + e.method + " for " + e.name);
    Inflater inf = new Inflater(true);
    inf.setInput(raw);
    byte[] out = new byte[(int) e.usize];
    try {
      int n = 0;
      while (n < out.length) {
        int r = inf.inflate(out, n, out.length - n);
        if (r == 0 && (inf.finished() || inf.needsInput())) break;
        n += r;
      }
      if (n != out.length) throw new IOException("short inflate for " + e.name);
    } catch (java.util.zip.DataFormatException ex) {
      throw new IOException("corrupt data for " + e.name, ex);
    } finally {
      inf.end();
    }
    return out;
  }

  /** Writes a new zip: raw copies of existing entries plus freshly added ones. */
  public static final class Writer implements AutoCloseable {
    private final OutputStream out;
    private long pos = 0;
    private final List<Entry> done = new ArrayList<>();
    private final byte[] buf = new byte[256 * 1024];

    public Writer(File file) throws IOException {
      this.out = new BufferedOutputStream(new FileOutputStream(file), 1 << 20);
    }

    private void w(byte[] b, int off, int len) throws IOException { out.write(b, off, len); pos += len; }
    private void w(byte[] b) throws IOException { w(b, 0, b.length); }
    private static void le16(ByteBuffer b, int v) { b.putShort((short) v); }
    private static void le32(ByteBuffer b, long v) { b.putInt((int) v); }

    private static int alignmentFor(String name, int method) {
      if (method != STORED) return 1;
      return name.endsWith(".so") ? 4096 : 4;
    }

    private Entry header(Entry like, String name, int method, long crc, long csize, long usize) throws IOException {
      byte[] nb = name.getBytes(StandardCharsets.UTF_8);
      int align = alignmentFor(name, method);
      int extraLen = 0;
      if (align > 1) {
        long base = pos + 30 + nb.length;
        extraLen = (int) ((align - (base % align)) % align);
        if (extraLen > 0 && extraLen < 4) extraLen += align;      // an extra field needs at least 4 bytes
      }
      ByteBuffer h = ByteBuffer.allocate(30 + nb.length + extraLen).order(ByteOrder.LITTLE_ENDIAN);
      le32(h, 0x04034b50L);
      le16(h, like.versionNeeded == 0 ? 20 : like.versionNeeded);
      le16(h, 0x0800);                                            // UTF-8 names, no data descriptor
      le16(h, method);
      le16(h, like.time);
      le16(h, like.date);
      le32(h, crc);
      le32(h, csize);
      le32(h, usize);
      le16(h, nb.length);
      le16(h, extraLen);
      h.put(nb);
      if (extraLen > 0) { le16(h, 0xD935); le16(h, extraLen - 4); h.put(new byte[extraLen - 4]); }
      Entry e = new Entry();
      e.name = name; e.versionMade = like.versionMade == 0 ? 20 : like.versionMade; e.versionNeeded = like.versionNeeded == 0 ? 20 : like.versionNeeded;
      e.flags = 0x0800; e.method = method; e.time = like.time; e.date = like.date; e.crc = crc; e.csize = csize; e.usize = usize;
      e.internalAttr = like.internalAttr; e.externalAttr = like.externalAttr; e.localOffset = pos;
      w(h.array());
      done.add(e);
      return e;
    }

    /** Copies an entry's stored/compressed bytes unchanged. */
    public void copy(RandomAccessFile src, Entry e) throws IOException {
      header(e, e.name, e.method, e.crc, e.csize, e.usize);
      src.seek(dataStart(src, e));
      long left = e.csize;
      while (left > 0) {
        int n = src.read(buf, 0, (int) Math.min(buf.length, left));
        if (n < 0) throw new IOException("unexpected end of file copying " + e.name);
        w(buf, 0, n);
        left -= n;
      }
    }

    /** Adds new content. Stored entries stay uncompressed (needed for resources.arsc), others are deflated. */
    public void add(Entry like, String name, byte[] data, boolean store) throws IOException {
      CRC32 crc = new CRC32();
      crc.update(data);
      if (store) {
        header(like, name, STORED, crc.getValue(), data.length, data.length);
        w(data);
      } else {
        Deflater d = new Deflater(6, true);
        d.setInput(data);
        d.finish();
        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(data.length / 2 + 64);
        byte[] tmp = new byte[8192];
        while (!d.finished()) { int n = d.deflate(tmp); bo.write(tmp, 0, n); }
        d.end();
        byte[] c = bo.toByteArray();
        header(like, name, DEFLATED, crc.getValue(), c.length, data.length);
        w(c);
      }
    }

    public void finish() throws IOException {
      long cdStart = pos;
      for (Entry e : done) {
        byte[] nb = e.name.getBytes(StandardCharsets.UTF_8);
        ByteBuffer c = ByteBuffer.allocate(46 + nb.length).order(ByteOrder.LITTLE_ENDIAN);
        le32(c, 0x02014b50L);
        le16(c, e.versionMade); le16(c, e.versionNeeded); le16(c, e.flags); le16(c, e.method); le16(c, e.time); le16(c, e.date);
        le32(c, e.crc); le32(c, e.csize); le32(c, e.usize);
        le16(c, nb.length); le16(c, 0); le16(c, 0); le16(c, 0);
        le16(c, e.internalAttr); le32(c, e.externalAttr); le32(c, e.localOffset);
        c.put(nb);
        w(c.array());
      }
      long cdSize = pos - cdStart;
      ByteBuffer z = ByteBuffer.allocate(22).order(ByteOrder.LITTLE_ENDIAN);
      le32(z, 0x06054b50L); le16(z, 0); le16(z, 0); le16(z, done.size()); le16(z, done.size());
      le32(z, cdSize); le32(z, cdStart); le16(z, 0);
      w(z.array());
      out.flush();
    }

    @Override public void close() throws IOException { out.close(); }
  }
}
