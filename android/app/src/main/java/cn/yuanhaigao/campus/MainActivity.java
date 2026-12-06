package cn.yuanhaigao.campus;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;

/** Full-screen launcher for the offline campus bundled in this APK. */
public final class MainActivity extends Activity {
    private static final String ASSETS = "https://appassets.androidplatform.net/assets/";
    private static final String GAME = ASSETS + "index.html";
    private static final String WEATHER_URL = "https://api.open-meteo.com/v1/forecast?latitude=44.57149&longitude=129.38539&current=temperature_2m,weather_code,cloud_cover,precipitation,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms&timeformat=unixtime&timezone=UTC&forecast_days=1";
    private static final String WEATHER_SOURCE = "https://open-meteo.com/";
    private static final String WEATHER_LICENSE = "https://creativecommons.org/licenses/by/4.0/";
    private static final String FEEDBACK = "https://v.wjx.cn/vm/PUKctDh.aspx";
    private WebView game;
    private LanBridge lan;
    private Runnable pendingBack;
    private Runnable stopThermalListener;
    private boolean pageReady;
    private boolean active;
    private int thermalLevel;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        game = new WebView(this);
        game.setBackgroundColor(getColor(R.color.intro_background));
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setUserAgentString(settings.getUserAgentString() + " YuanHaiGaoApp/3.2");
        game.setWebViewClient(new CampusClient());
        game.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            if (right - left != oldRight - oldLeft || bottom - top != oldBottom - oldTop) publishViewport();
        });
        setContentView(game);
        if (Build.VERSION.SDK_INT >= 33) {
            BackApi33.register(this);
        }
        enterFullscreen();
        game.loadUrl(GAME);
    }

    private static final class BackApi33 {
        static void register(MainActivity activity) {
            activity.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, activity::handleBack);
        }
    }

    /** Kept out of the API 23 launcher path; callbacks are delivered on the main thread. */
    private static final class ThermalApi29 implements PowerManager.OnThermalStatusChangedListener, Runnable {
        private final PowerManager power;
        private final MainActivity activity;
        private boolean attached;

        private ThermalApi29(PowerManager power, MainActivity activity) {
            this.power = power;
            this.activity = activity;
        }

        static Runnable observe(MainActivity activity) {
            activity.thermalLevel = 0;
            PowerManager power = (PowerManager) activity.getSystemService(POWER_SERVICE);
            if (power == null) return null;
            ThermalApi29 observer = new ThermalApi29(power, activity);
            try {
                activity.thermalLevel = power.getCurrentThermalStatus();
                observer.attached = true;
                power.addThermalStatusListener(observer);
                return observer;
            } catch (RuntimeException unavailable) {
                observer.attached = false;
                return null;
            }
        }

        @Override
        public void onThermalStatusChanged(int status) {
            if (attached && activity.active && activity.thermalLevel != status) {
                activity.thermalLevel = status;
                activity.publishThermalLevel();
            }
        }

        @Override
        public void run() {
            attached = false;
            try {
                power.removeThermalStatusListener(this);
            } catch (RuntimeException serviceUnavailable) {
                // A disconnected service cannot deliver a usable callback.
            }
        }
    }

    private void publishThermalLevel() {
        if (pageReady) game.evaluateJavascript("window.yhgThermalLevel=" + thermalLevel
                + ";if(typeof window.yhgThermal==='function')window.yhgThermal(window.yhgThermalLevel);", null);
    }

    private void publishLifecycle() {
        // The game must see the current hardware state before foreground input or rendering can resume.
        if (pageReady) game.evaluateJavascript("window.yhgAppActive=" + active
                + ";window.yhgThermalLevel=" + thermalLevel
                + ";if(typeof window.yhgThermal==='function')window.yhgThermal(window.yhgThermalLevel);"
                + "if(typeof window.yhgActive==='function')window.yhgActive(window.yhgAppActive);", null);
    }

    // These are the actual app window dimensions after Android has laid out the WebView.
    // They also respect letterboxing, system bars and the user's display resolution setting.
    private void publishViewport() {
        int width = game.getWidth(), height = game.getHeight();
        if (pageReady && width > 0 && height > 0) {
            game.evaluateJavascript("window.yhgViewport=[" + width + "," + height
                    + "];window.dispatchEvent(new Event('yhg-viewportchange'));", null);
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBack();
    }

    @SuppressWarnings("deprecation")
    private void handleBack() {
        if (pendingBack != null) return;
        // Also allow a normal Back action if the WebView is busy or its renderer has stopped.
        Runnable fallback = () -> {
            pendingBack = null;
            super.onBackPressed();
        };
        pendingBack = fallback;
        game.postDelayed(fallback, 1500);
        game.evaluateJavascript("typeof window.yhgBack === 'function' && window.yhgBack() === true",
                result -> {
                    if (pendingBack != fallback) return;
                    game.removeCallbacks(fallback);
                    pendingBack = null;
                    if (!"true".equals(result)) super.onBackPressed();
                });
    }

    private final class CampusClient extends WebViewClient {
        @Override
        public void onPageStarted(WebView view, String url, Bitmap icon) {
            pageReady = false;
            if (lan != null) { lan.close(); lan = null; }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (GAME.equals(url)) {
                pageReady = true;
                publishLifecycle();
                publishViewport();
                if (lan == null) {
                    lan = new LanBridge(view, name -> getAssets().open(name, AssetManager.ACCESS_STREAMING));
                    lan.install();
                }
            }
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            if (isWeatherRequest(url, request.getMethod(), request.isForMainFrame())) return null;
            if (!url.startsWith(ASSETS)) {
                if (url.startsWith("blob:") || url.startsWith("data:")) return null;
                return missingAsset();
            }

            String name = url.substring(ASSETS.length());
            boolean html = name.equals("index.html");
            if (!request.getMethod().equals("GET") ||
                    (!html && !name.equals("campus.glb") && !name.equals("student.glb"))) {
                return missingAsset();
            }
            try {
                InputStream data = getAssets().open(name, AssetManager.ACCESS_STREAMING);
                if (html) {
                    String policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
                            + "img-src 'self' blob: data:; connect-src 'self' blob: data: https://api.open-meteo.com/v1/forecast; "
                            + "frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
                    return new WebResourceResponse("text/html", "UTF-8", 200, "OK",
                            Collections.singletonMap("Content-Security-Policy", policy), data);
                }
                return new WebResourceResponse("model/gltf-binary", null, data);
            } catch (IOException missing) {
                return missingAsset();
            }
        }

        private WebResourceResponse missingAsset() {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    Collections.<String, String>emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (!request.isForMainFrame()) {
                return true;
            }
            return handleNavigation(request.getUrl().toString());
        }

        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return handleNavigation(url);
        }
    }

    static boolean isWeatherRequest(String url, String method, boolean mainFrame) {
        // Only this read-only city forecast is a network resource. This is not a
        // native URL proxy; assets and all other external requests keep their rules.
        return !mainFrame && "GET".equals(method) && WEATHER_URL.equals(url);
    }

    private boolean handleNavigation(String url) {
        if (GAME.equals(url)) {
            return false;
        }
        if (WEATHER_SOURCE.equals(url) || WEATHER_LICENSE.equals(url)) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (ActivityNotFoundException missingBrowser) {
                Toast.makeText(this, "未找到可打开链接的浏览器", Toast.LENGTH_LONG).show();
            }
            return true;
        }
        // Some WebViews omit an empty fragment from the event's URL.
        if (FEEDBACK.equals(url) || (FEEDBACK + "#").equals(url)) {
            Intent browser = new Intent(Intent.ACTION_VIEW, Uri.parse(FEEDBACK + "#"));
            try {
                startActivity(browser);
            } catch (ActivityNotFoundException missingBrowser) {
                Toast.makeText(this, "未找到可打开问卷的浏览器", Toast.LENGTH_LONG).show();
            }
        }
        return true;
    }

    @SuppressWarnings("deprecation")
    private void enterFullscreen() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterFullscreen();
    }

    @Override
    protected void onResume() {
        super.onResume();
        active = true;
        if (Build.VERSION.SDK_INT >= 29) {
            stopThermalListener = ThermalApi29.observe(this);
        }
        publishLifecycle();
        publishViewport();
        game.onResume();
        game.resumeTimers();
    }

    @Override
    protected void onPause() {
        active = false;
        if (pendingBack != null) {
            game.removeCallbacks(pendingBack);
            pendingBack = null;
        }
        if (stopThermalListener != null) {
            stopThermalListener.run();
            stopThermalListener = null;
        }
        publishLifecycle();
        game.onPause();
        game.pauseTimers();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (lan != null) { lan.close(); lan = null; }
        if (game.getParent() instanceof ViewGroup) {
            ((ViewGroup) game.getParent()).removeView(game);
        }
        game.destroy();
        super.onDestroy();
    }
}
