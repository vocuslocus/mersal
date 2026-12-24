package app.mersal;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewAssetLoader;

/** Shows the bundled web app and adds location and arrival notifications. */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net", HOME = "https://" + HOST + "/";
    private WebView web;
    private GeolocationPermissions.Callback geo;
    private String geoOrigin;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.sea));
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        root.addView(web);
        setContentView(root);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, in) -> {
            Insets i = in.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsetsCompat.CONSUMED;
        });

        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(), "MersalAndroid");
        WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return assets.shouldInterceptRequest(r.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (HOST.equals(u.getHost())) return false;
                if ("https".equals(u.getScheme())) startActivity(new Intent(Intent.ACTION_VIEW, u));
                return true; // nothing foreign loads beside the bridge
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                if (located()) {
                    cb.invoke(origin, true, false);
                    return;
                }
                geo = cb;
                geoOrigin = origin;
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 1);
            }
        });
        if (state == null || web.restoreState(state) == null) web.loadUrl(page(getIntent()));
    }

    /** Precise or approximate, whichever the person chose: the app only keeps about 10 km. */
    private boolean located() {
        return checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    /** The browser hands back app.mersal://auth?code=… after Google. Only those two values go on to the page. */
    private static boolean fromGoogle(Intent i) {
        return i != null && i.getData() != null && "app.mersal".equals(i.getData().getScheme()) && i.getData().isHierarchical();
    }

    private static String page(Intent i) {
        if (fromGoogle(i)) {
            String code = i.getData().getQueryParameter("code"), err = i.getData().getQueryParameter("error");
            return HOME + "index.html?" + (code != null ? "code=" + Uri.encode(code) : "error=" + Uri.encode(err == null ? "" : err));
        }
        return HOME + "index.html" + (i != null && i.getBooleanExtra("inbox", false) ? "#inbox" : "");
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (fromGoogle(i)) web.loadUrl(page(i));
        if (i.getBooleanExtra("inbox", false)) web.evaluateJavascript("location.hash='inbox';window.mersalRefresh&&mersalRefresh()", null);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] res) {
        if (code != 1 || geo == null) return;
        geo.invoke(geoOrigin, located(), false);
        geo = null;
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    private class Bridge {
        /** Google refuses to run inside a WebView, so sign-in happens in the browser. */
        @JavascriptInterface
        public void browse(String url) {
            Uri u = Uri.parse(url);
            if (!"https".equals(u.getScheme()) || !"/auth/v1/authorize".equals(u.getPath())) return;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, u));
            } catch (android.content.ActivityNotFoundException e) {
                // no browser installed: nothing to open
            }
        }

        @JavascriptInterface
        public void share(String text) {
            startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null));
        }

        /** Called on login, on start, and with empty strings on logout. */
        @JavascriptInterface
        public void session(String token, String url, String key) {
            ArrivalWorker.session(getApplicationContext(), token, url, key);
            if (!token.isEmpty() && Build.VERSION.SDK_INT >= 33) runOnUiThread(() -> {
                if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2);
            });
        }
    }
}
