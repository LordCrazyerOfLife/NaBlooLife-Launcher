package com.nabloolife.launcher;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.StatFs;
import android.provider.Settings;
import android.os.Bundle;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.nabloolife.launcher.patch.ApkPatcher;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.KeyStore;

/** The native half of the launcher: downloads, patching + signing, installing, launching, and the mod player. */
@CapacitorPlugin(name = "Launcher")
public class LauncherPlugin extends Plugin {
  // The key patched copies are signed with. It ships inside the launcher so a patched game can be updated by a later patch.
  private static final String KEY_ASSET = "launcher-patch.p12", KEY_ALIAS = "patch", KEY_PASS = "nabloolife-launcher";

  private Context ctx() { return getContext(); }

  private File filesDir() {
    File d = ctx().getExternalFilesDir("apks");
    if (d == null) d = new File(ctx().getFilesDir(), "apks");
    if (!d.exists()) d.mkdirs();
    return d;
  }

  private static String safeName(String n) { return n.replaceAll("[^A-Za-z0-9._-]", "_"); }

  // ---- what is installed ----------------------------------------------------------------------------------------------
  @PluginMethod
  public void getInstalled(PluginCall call) {
    String pkg = call.getString("package");
    JSObject r = new JSObject();
    try {
      PackageInfo p = ctx().getPackageManager().getPackageInfo(pkg, 0);
      r.put("installed", true);
      r.put("versionName", p.versionName);
      r.put("versionCode", Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode);
      r.put("lastUpdate", p.lastUpdateTime);
    } catch (PackageManager.NameNotFoundException e) {
      r.put("installed", false);
    }
    call.resolve(r);
  }

  @PluginMethod
  public void launch(PluginCall call) {
    Intent i = ctx().getPackageManager().getLaunchIntentForPackage(call.getString("package"));
    if (i == null) { call.reject("That app is not installed."); return; }
    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    ctx().startActivity(i);
    call.resolve();
  }

  @PluginMethod
  public void uninstall(PluginCall call) {
    Intent i = new Intent(Intent.ACTION_DELETE, Uri.parse("package:" + call.getString("package")));
    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    ctx().startActivity(i);
    call.resolve();
  }

  // ---- files -------------------------------------------------------------------------------------------------------------
  @PluginMethod
  public void fileInfo(PluginCall call) {
    File f = new File(filesDir(), safeName(call.getString("name")));
    JSObject r = new JSObject();
    r.put("exists", f.exists());
    r.put("size", f.length());
    r.put("modified", f.lastModified());
    call.resolve(r);
  }

  @PluginMethod
  public void listFiles(PluginCall call) {
    JSArray a = new JSArray();
    File[] fs = filesDir().listFiles();
    if (fs != null) for (File f : fs) { JSObject o = new JSObject(); o.put("name", f.getName()); o.put("size", f.length()); o.put("modified", f.lastModified()); a.put(o); }
    JSObject r = new JSObject();
    r.put("files", a);
    call.resolve(r);
  }

  @PluginMethod
  public void deleteFile(PluginCall call) {
    File d = filesDir();
    String n = call.getString("name");
    if (n == null) { File[] fs = d.listFiles(); if (fs != null) for (File f : fs) f.delete(); }
    else new File(d, safeName(n)).delete();
    call.resolve();
  }

  @PluginMethod
  public void freeSpace(PluginCall call) {
    StatFs s = new StatFs(filesDir().getPath());
    JSObject r = new JSObject();
    r.put("free", s.getAvailableBytes());
    r.put("total", s.getTotalBytes());
    call.resolve(r);
  }

  // ---- download (resumes a partly downloaded file) ---------------------------------------------------------------------
  @PluginMethod
  public void download(final PluginCall call) {
    final String url = call.getString("url"), name = safeName(call.getString("name", "download.apk"));
    new Thread(() -> {
      File out = new File(filesDir(), name), part = new File(filesDir(), name + ".part");
      HttpURLConnection c = null;
      try {
        long have = part.exists() ? part.length() : 0;
        c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000); c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent", "NaBlooLife-Launcher");
        if (have > 0) c.setRequestProperty("Range", "bytes=" + have + "-");
        int code = c.getResponseCode();
        if (code != 200 && code != 206) { call.reject("Download failed (HTTP " + code + ")."); return; }
        long total = c.getContentLengthLong();
        boolean resumed = code == 206;
        if (!resumed) have = 0;
        total = total > 0 ? total + have : -1;
        long done = have, lastNote = 0;
        try (InputStream in = c.getInputStream(); FileOutputStream fo = new FileOutputStream(part, resumed)) {
          byte[] buf = new byte[128 * 1024];
          int n;
          while ((n = in.read(buf)) > 0) {
            fo.write(buf, 0, n);
            done += n;
            long now = System.currentTimeMillis();
            if (now - lastNote > 250) {
              lastNote = now;
              JSObject p = new JSObject(); p.put("name", name); p.put("done", done); p.put("total", total);
              notifyListeners("progress", p);
            }
          }
        }
        if (total > 0 && part.length() != total) { call.reject("The download was cut short. Try again to continue it."); return; }
        if (out.exists()) out.delete();
        if (!part.renameTo(out)) { call.reject("Could not save the file."); return; }
        JSObject r = new JSObject(); r.put("name", name); r.put("size", out.length());
        call.resolve(r);
      } catch (Exception e) {
        call.reject("Download failed: " + e.getMessage() + " (tap again to continue)");
      } finally { if (c != null) c.disconnect(); }
    }, "launcher-download").start();
  }

  // ---- patch -------------------------------------------------------------------------------------------------------------
  @PluginMethod
  public void patch(final PluginCall call) {
    final String base = safeName(call.getString("base")), out = safeName(call.getString("out", "NaBlooLife-patched.apk"));
    final boolean rename = call.getBoolean("rename", true);
    final JSArray mods = call.getArray("mods");
    new Thread(() -> {
      try {
        ApkPatcher.Options o = new ApkPatcher.Options();
        o.renamePackage = rename;
        for (int i = 0; i < mods.length(); i++) {
          JSONObject m = mods.getJSONObject(i);
          o.mods.add(new ApkPatcher.Mod(m.getString("id"), m.optString("name", m.getString("id")), ModStore.read(ctx(), m.getString("id"))));
        }
        o.progress = (what, pct) -> { JSObject p = new JSObject(); p.put("what", what); p.put("percent", pct); notifyListeners("patchProgress", p); };
        KeyStore ks = KeyStore.getInstance("PKCS12");
        try (InputStream k = ctx().getAssets().open(KEY_ASSET)) { ks.load(k, KEY_PASS.toCharArray()); }
        File in = new File(filesDir(), base), dst = new File(filesDir(), out);
        if (!in.exists()) { call.reject("The game file is not downloaded yet."); return; }
        ApkPatcher.Result r = ApkPatcher.patch(in, dst, ks, KEY_ALIAS, KEY_PASS.toCharArray(), o);
        JSObject res = new JSObject();
        res.put("name", out); res.put("size", dst.length());
        res.put("originalPackage", r.originalPackage); res.put("finalPackage", r.finalPackage);
        res.put("renamed", r.renamed); res.put("mods", r.modsAdded);
        call.resolve(res);
      } catch (Throwable t) {
        call.reject("Patching failed: " + t.getMessage());
      }
    }, "launcher-patch").start();
  }

  // ---- install -------------------------------------------------------------------------------------------------------------
  @PluginMethod
  public void canInstall(PluginCall call) {
    JSObject r = new JSObject();
    r.put("allowed", Build.VERSION.SDK_INT < 26 || ctx().getPackageManager().canRequestPackageInstalls());
    call.resolve(r);
  }

  @PluginMethod
  public void openInstallSettings(PluginCall call) {
    Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx().getPackageName()));
    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    ctx().startActivity(i);
    call.resolve();
  }

  @PluginMethod
  public void install(PluginCall call) {
    File f = new File(filesDir(), safeName(call.getString("name")));
    if (!f.exists()) { call.reject("That file is not downloaded."); return; }
    if (Build.VERSION.SDK_INT >= 26 && !ctx().getPackageManager().canRequestPackageInstalls()) {
      Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx().getPackageName()));
      s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      ctx().startActivity(s);
      call.reject("Allow installing apps from the launcher in the screen that just opened, then tap Install again.");
      return;
    }
    Uri uri = FileProvider.getUriForFile(ctx(), ctx().getPackageName() + ".fileprovider", f);
    Intent i = new Intent(Intent.ACTION_VIEW);
    i.setDataAndType(uri, "application/vnd.android.package-archive");
    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
    ctx().startActivity(i);
    call.resolve();
  }

  // ---- the user's own mods ---------------------------------------------------------------------------------------------
  @PluginMethod
  public void saveMod(PluginCall call) {
    try { ModStore.save(ctx(), call.getString("id"), call.getString("code").getBytes("UTF-8")); call.resolve(); }
    catch (Exception e) { call.reject("Could not save the mod: " + e.getMessage()); }
  }

  @PluginMethod
  public void deleteMod(PluginCall call) { ModStore.delete(ctx(), call.getString("id")); call.resolve(); }

  // ---- play with mods -------------------------------------------------------------------------------------------------
  @PluginMethod
  public void openPlayer(PluginCall call) {
    JSArray ids = call.getArray("mods");
    String[] mods = new String[ids == null ? 0 : ids.length()];
    try { for (int i = 0; i < mods.length; i++) mods[i] = ids.getString(i); } catch (Exception ignored) {}
    Intent i = new Intent(ctx(), PlayerActivity.class);
    i.putExtra(PlayerActivity.EXTRA_URL, call.getString("url", "https://www.nabloolife.com/game.html"));
    i.putExtra(PlayerActivity.EXTRA_MODS, mods);
    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    ctx().startActivity(i);
    call.resolve();
  }

  // ---- the game's files, through its NblProvider (no storage permission: you allow it in a normal Android prompt) ------------
  // content://PACKAGE.nbl/config/KEY and /saves/ID, guarded by the permission PACKAGE.FILES that the game defines.
  private static Uri fileUri(String pkg, String kind, String name) {
    return new Uri.Builder().scheme("content").authority(pkg + ".nbl").appendPath("save".equals(kind) ? "saves" : "config").appendPath(name).build();
  }

  private boolean permDefined(String pkg) {
    try { ctx().getPackageManager().getPermissionInfo(pkg + ".FILES", 0); return true; } catch (PackageManager.NameNotFoundException e) { return false; }
  }

  private boolean granted(String pkg) { return ctx().checkSelfPermission(pkg + ".FILES") == PackageManager.PERMISSION_GRANTED; }

  private static String pkgOf(PluginCall call) { return call.getString("pkg", "com.nabloolife.overhaul"); }

  @PluginMethod
  public void sharedStatus(PluginCall call) {
    String pkg = pkgOf(call);
    JSObject r = new JSObject();
    boolean installed;
    try { ctx().getPackageManager().getPackageInfo(pkg, 0); installed = true; } catch (PackageManager.NameNotFoundException e) { installed = false; }
    r.put("pkg", pkg);
    r.put("installed", installed);
    r.put("supported", installed && permDefined(pkg));     // false for a game build without file storage
    r.put("access", installed && permDefined(pkg) && granted(pkg));
    r.put("root", pkg);
    r.put("exists", true);
    call.resolve(r);
  }

  @PluginMethod
  public void requestSharedAccess(PluginCall call) {
    String pkg = pkgOf(call);
    if (!permDefined(pkg)) { call.reject("This version of the game can't share its files yet. Update the game first."); return; }
    if (granted(pkg)) { call.resolve(); return; }
    getBridge().getActivity().requestPermissions(new String[] { pkg + ".FILES" }, 4711);   // the screen checks again when you come back
    call.resolve();
  }

  private Bundle providerCall(PluginCall call, String method, Bundle extras) {
    String pkg = pkgOf(call);
    if (!granted(pkg)) { call.reject("Allow the launcher to manage NaBlooLife's saves and settings first."); return null; }
    try {
      return ctx().getContentResolver().call(Uri.parse("content://" + pkg + ".nbl"), method, null, extras);
    } catch (Exception e) { call.reject("The game did not answer: " + e.getMessage()); return null; }
  }

  private static JSArray infos(java.util.ArrayList<Bundle> l) {
    JSArray a = new JSArray();
    if (l != null) for (Bundle b : l) { JSObject o = new JSObject(); o.put("name", b.getString("name")); o.put("size", b.getLong("size")); o.put("modified", b.getLong("modified")); if (b.containsKey("head")) o.put("head", b.getString("head")); a.put(o); }
    return a;
  }

  @PluginMethod
  public void sharedList(PluginCall call) {
    Bundle b = providerCall(call, "list", null);
    if (b == null) return;
    JSObject r = new JSObject();
    r.put("config", infos(b.getParcelableArrayList("config")));
    r.put("saves", infos(b.getParcelableArrayList("saves")));
    r.put("root", pkgOf(call));
    call.resolve(r);
  }

  @PluginMethod
  public void sharedRead(PluginCall call) {
    String pkg = pkgOf(call);
    if (!granted(pkg)) { call.reject("Allow the launcher to manage NaBlooLife's saves and settings first."); return; }
    JSObject r = new JSObject();
    try (InputStream in = ctx().getContentResolver().openInputStream(fileUri(pkg, call.getString("kind"), call.getString("name")))) {
      r.put("value", new String(ModStore.readAll(in), "UTF-8"));
    } catch (java.io.FileNotFoundException e) {
      r.put("value", JSObject.NULL);                         // the file does not exist
    } catch (Exception e) { call.reject("Could not read the file: " + e.getMessage()); return; }
    call.resolve(r);
  }

  @PluginMethod
  public void sharedWrite(PluginCall call) {
    String pkg = pkgOf(call);
    if (!granted(pkg)) { call.reject("Allow the launcher to manage NaBlooLife's saves and settings first."); return; }
    try (java.io.OutputStream o = ctx().getContentResolver().openOutputStream(fileUri(pkg, call.getString("kind"), call.getString("name")), "wt")) {
      o.write(call.getString("value", "").getBytes("UTF-8"));
    } catch (Exception e) { call.reject("Could not write the file: " + e.getMessage()); return; }
    call.resolve();
  }

  @PluginMethod
  public void sharedDelete(PluginCall call) {
    Bundle x = new Bundle(); x.putString("kind", call.getString("kind")); x.putString("name", call.getString("name"));
    if (providerCall(call, "delete", x) != null) call.resolve();
  }

  /** Copies every setting and save into the launcher's own folder: Android/data/com.nabloolife.launcher/files/backups/STAMP */
  @PluginMethod
  public void sharedBackup(final PluginCall call) {
    final String pkg = pkgOf(call);
    final Bundle b = providerCall(call, "list", null);
    if (b == null) return;
    new Thread(() -> {
      try {
        String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date());
        File base = ctx().getExternalFilesDir("backups");
        if (base == null) base = new File(ctx().getFilesDir(), "backups");
        File dst = new File(base, stamp);
        int n = 0;
        for (String[] kind : new String[][] { { "config", "config" }, { "saves", "save" } }) {
          java.util.ArrayList<Bundle> l = b.getParcelableArrayList(kind[0]);
          if (l == null) continue;
          File dir = new File(dst, kind[0]); dir.mkdirs();
          for (Bundle f : l) {
            try (InputStream in = ctx().getContentResolver().openInputStream(fileUri(pkg, kind[1], f.getString("name")));
                 FileOutputStream o = new FileOutputStream(new File(dir, Uri.encode(f.getString("name")) + ".json"))) {
              o.write(ModStore.readAll(in)); n++;
            }
          }
        }
        JSObject r = new JSObject(); r.put("name", stamp); r.put("path", dst.getAbsolutePath()); r.put("files", n);
        call.resolve(r);
      } catch (Exception e) { call.reject("Backup failed: " + e.getMessage()); }
    }, "launcher-backup").start();
  }
}
