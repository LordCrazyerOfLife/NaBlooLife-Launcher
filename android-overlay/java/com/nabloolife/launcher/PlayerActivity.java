package com.nabloolife.launcher;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.util.ArrayList;
import java.util.List;

/**
 * "Play with mods": the game runs in this WebView (storage is the launcher's own, separate from the normal game app)
 * and the chosen mods are run on every page load, right after the game's own scripts.
 */
public class PlayerActivity extends Activity {
  static final String EXTRA_URL = "url", EXTRA_MODS = "mods";
  private static final int REQ_FILE = 71, REQ_PERM = 72;
  private WebView web;
  private boolean injected = false;
  private ValueCallback<Uri[]> chooser;
  private PermissionRequest pendingPermission;

  @Override
  protected void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    web = new WebView(this);
    setContentView(web);
    immersive();

    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    CookieManager.getInstance().setAcceptCookie(true);
    CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

    final String[] mods = getIntent().getStringArrayExtra(EXTRA_MODS) == null ? new String[0] : getIntent().getStringArrayExtra(EXTRA_MODS);
    final String url = getIntent().getStringExtra(EXTRA_URL);
    final String host = Uri.parse(url).getHost();

    web.setWebViewClient(new WebViewClient() {
      @Override public void onPageStarted(WebView v, String u, Bitmap icon) { injected = false; }

      @Override public void onPageFinished(WebView v, String u) {
        if (injected) return;
        injected = true;
        for (String id : mods) {
          try {
            String code = new String(ModStore.read(PlayerActivity.this, id), "UTF-8");
            v.evaluateJavascript(code, null);
          } catch (Exception e) {
            Log.w("Launcher", "mod " + id + " not injected: " + e);
          }
        }
      }

      @Override public boolean shouldOverrideUrlLoading(WebView v, android.webkit.WebResourceRequest r) {
        Uri u = r.getUrl();
        if (host != null && host.equals(u.getHost())) return false;            // the game itself stays in the app
        if ("http".equals(u.getScheme()) || "https".equals(u.getScheme())) {   // other websites open in the browser
          try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
          return true;
        }
        return false;
      }
    });

    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (chooser != null) chooser.onReceiveValue(null);
        chooser = cb;
        try {
          Intent i = p.createIntent();
          startActivityForResult(i, REQ_FILE);
          return true;
        } catch (Exception e) { chooser = null; return false; }
      }

      @Override public void onPermissionRequest(final PermissionRequest r) {
        runOnUiThread(() -> {
          List<String> need = new ArrayList<>();
          for (String res : r.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res) && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.CAMERA);
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res) && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.RECORD_AUDIO);
          }
          if (need.isEmpty()) { r.grant(r.getResources()); return; }
          pendingPermission = r;
          requestPermissions(need.toArray(new String[0]), REQ_PERM);
        });
      }

      @Override public boolean onConsoleMessage(ConsoleMessage m) {
        Log.d("LauncherPlayer", m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
        return true;
      }
    });

    if (b != null) web.restoreState(b); else web.loadUrl(url);
  }

  @Override public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
    super.onRequestPermissionsResult(code, perms, results);
    if (code != REQ_PERM || pendingPermission == null) return;
    boolean all = results.length > 0;
    for (int r : results) if (r != PackageManager.PERMISSION_GRANTED) all = false;
    if (all) pendingPermission.grant(pendingPermission.getResources()); else pendingPermission.deny();
    pendingPermission = null;
  }

  @Override protected void onActivityResult(int req, int res, Intent data) {
    if (req == REQ_FILE && chooser != null) {
      chooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
      chooser = null;
      return;
    }
    super.onActivityResult(req, res, data);
  }

  @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }
  @Override protected void onPause() { super.onPause(); web.onPause(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); immersive(); }
  @Override protected void onDestroy() { if (web != null) { web.stopLoading(); web.destroy(); } super.onDestroy(); }

  @Override public void onBackPressed() { finish(); }

  private void immersive() {
    View d = getWindow().getDecorView();
    d.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
  }
}
