package app.tradsee;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.webkit.JavascriptInterface;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;

/**
 * Chartsee: schlanke Hülle um die Chart-App in assets/.
 * Die Dateien werden über eine interne https-Adresse ausgeliefert, damit
 * localStorage und Netzwerkzugriffe wie in einem normalen Browser funktionieren.
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.tradsee.app";
    private static final String START_URL = "https://" + HOST + "/index.html";

    private WebView web;

    /* Sicherung als Datei (ab 1.36): Speichern/Laden über die Android-Dateiauswahl (Storage Access Framework, keine
       Speicher-Berechtigung nötig). Für die automatische Sicherung wählt man einmal eine Datei; die App behält das
       Schreibrecht darauf (persistable URI permission) und überschreibt sie nach jeder Änderung. */
    private static final int REQ_SAVE = 41, REQ_OPEN = 42, REQ_AUTO = 43;
    private static final int MAX_READ = 20 * 1024 * 1024;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private SharedPreferences prefs;
    private volatile String pendingSave;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor("#0B0F17"));
        window.setNavigationBarColor(Color.parseColor("#0B0F17"));

        prefs = getSharedPreferences("chartsee", MODE_PRIVATE);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0B0F17"));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);

        web.addJavascriptInterface(new Bridge(), "TradseeNative");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (!HOST.equals(u.getHost())) {
                    return null; // Netzwerkanfragen (Binance) laufen normal
                }
                String path = u.getPath() == null ? "" : u.getPath();
                while (path.startsWith("/")) path = path.substring(1);
                if (path.isEmpty()) path = "index.html";
                if (path.contains("..")) return notFound();
                try {
                    InputStream in = getAssets().open(path);
                    return new WebResourceResponse(mime(path), "utf-8", in);
                } catch (IOException e) {
                    return notFound();
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (HOST.equals(u.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignored) {
                }
                return true;
            }
        });

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(START_URL);
        }
    }

    /** Texte für Meldungen an die App in der gewählten Sprache (ab 1.54; gesetzt von i18n.js über setLang). */
    private String tx(String de, String en) {
        String l = prefs != null ? prefs.getString("lang", null) : null;
        if (l == null) l = Locale.getDefault().getLanguage().startsWith("de") ? "de" : "en";
        return "en".equals(l) ? en : de;
    }

    /** Schnittstelle für app.js (window.TradseeNative). Ergebnisse kommen asynchron über window.tradseeFileResult. */
    private class Bridge {
        @JavascriptInterface
        public void setLang(String l) {
            if ("de".equals(l) || "en".equals(l)) prefs.edit().putString("lang", l).apply();
        }

        @JavascriptInterface
        public void saveFile(String name, String content) {
            pendingSave = content;
            runOnUiThread(() -> startDoc(Intent.ACTION_CREATE_DOCUMENT, name, REQ_SAVE, "save"));
        }

        @JavascriptInterface
        public void openFile() {
            runOnUiThread(() -> startDoc(Intent.ACTION_OPEN_DOCUMENT, null, REQ_OPEN, "open"));
        }

        @JavascriptInterface
        public void autoPick(String name, String content) {
            pendingSave = content;
            runOnUiThread(() -> startDoc(Intent.ACTION_CREATE_DOCUMENT, name, REQ_AUTO, "autopick"));
        }

        @JavascriptInterface
        public void autoWrite(String content) {
            final String u = prefs.getString("autoUri", null);
            if (u == null) return;
            io.execute(() -> {
                try {
                    write(Uri.parse(u), content);
                    result("auto", true, null, null, prefs.getString("autoName", ""));
                } catch (Exception e) {
                    result("auto", false, String.valueOf(e.getMessage()), null, prefs.getString("autoName", ""));
                }
            });
        }

        @JavascriptInterface
        public String autoInfo() {
            JSONObject o = new JSONObject();
            try {
                o.put("on", prefs.getString("autoUri", null) != null);
                o.put("name", prefs.getString("autoName", ""));
            } catch (JSONException ignored) {
            }
            return o.toString();
        }

        @JavascriptInterface
        public void autoOff() {
            String u = prefs.getString("autoUri", null);
            if (u != null) {
                try {
                    getContentResolver().releasePersistableUriPermission(Uri.parse(u),
                            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                } catch (Exception ignored) {
                }
            }
            prefs.edit().remove("autoUri").remove("autoName").apply();
        }

        /** Abruf für Börsen ohne CORS-Freigabe (ab 1.60). Ergebnis asynchron über window.__tsHttp(id, status, body).
            Nur https und nur die Börsen-Schnittstellen in HTTP_HOSTS. */
        @JavascriptInterface
        public void httpGet(final String id, final String url) {
            net.execute(() -> {
                int code = 0;
                String body = "";
                java.net.HttpURLConnection c = null;
                try {
                    java.net.URL u = new java.net.URL(url);
                    if (!"https".equals(u.getProtocol()) || !HTTP_HOSTS.contains(u.getHost())) throw new IOException("host");
                    c = (java.net.HttpURLConnection) u.openConnection();
                    c.setConnectTimeout(10000);
                    c.setReadTimeout(15000);
                    c.setInstanceFollowRedirects(false);
                    c.setRequestProperty("Accept", "application/json");
                    code = c.getResponseCode();
                    InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                    if (in != null) {
                        ByteArrayOutputStream bo = new ByteArrayOutputStream();
                        byte[] buf = new byte[16384];
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            bo.write(buf, 0, n);
                            if (bo.size() > 8 * 1024 * 1024) break;
                        }
                        in.close();
                        body = bo.toString("UTF-8");
                    }
                } catch (Exception e) {
                    code = 0;
                    body = "";
                } finally {
                    if (c != null) c.disconnect();
                }
                final String js = "window.__tsHttp&&window.__tsHttp(" + JSONObject.quote(id) + "," + code + "," + JSONObject.quote(body) + ")";
                web.post(() -> web.evaluateJavascript(js, null));
            });
        }
    }

    private static final java.util.Set<String> HTTP_HOSTS = new java.util.HashSet<>(java.util.Arrays.asList(
            "api.binance.com", "data-api.binance.vision", "fapi.binance.com",
            "api.bybit.com", "api.mexc.com", "api.gateio.ws", "api.kucoin.com", "api.bitget.com",
            "api.huobi.pro", "api.kraken.com", "api.bitvavo.com", "www.okx.com",
            "api.exchange.coinbase.com", "api.coinbase.com", "api.crypto.com"));
    /** Eigener Pool für Börsen-Abrufe, damit Dateisicherungen (io) nicht auf langsame Netzantworten warten. */
    private final ExecutorService net = Executors.newFixedThreadPool(4);

    private void startDoc(String action, String name, int req, String op) {
        Intent i = new Intent(action);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        if (Intent.ACTION_OPEN_DOCUMENT.equals(action)) {
            i.setType("*/*");   // JSON-Dateien werden von manchen Dateimanagern als octet-stream gemeldet
            i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/plain", "application/octet-stream"});
        } else {
            i.setType("application/json");
            if (name != null) i.putExtra(Intent.EXTRA_TITLE, name);
        }
        if (req == REQ_AUTO) {
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        }
        try {
            startActivityForResult(i, req);
        } catch (Exception e) {
            result(op, false, tx("Keine Dateiauswahl auf diesem Gerät verfügbar", "No file picker available on this device"), null, null);
        }
    }

    @Override
    protected void onActivityResult(int req, int code, Intent data) {
        super.onActivityResult(req, code, data);
        if (req != REQ_SAVE && req != REQ_OPEN && req != REQ_AUTO) return;
        final String op = req == REQ_SAVE ? "save" : req == REQ_OPEN ? "open" : "autopick";
        if (code != RESULT_OK || data == null || data.getData() == null) {
            pendingSave = null;
            result(op, false, "abgebrochen", null, null);
            return;
        }
        final Uri uri = data.getData();
        final String name = displayName(uri);
        final String content = pendingSave;
        pendingSave = null;
        if (req != REQ_OPEN && content == null) {
            // Die App wurde während der Dateiauswahl vom System beendet: Inhalt nicht mehr vorhanden, nichts überschreiben
            result(op, false, tx("Bitte erneut versuchen (die App wurde während der Dateiauswahl neu gestartet)", "Please try again (the app was restarted during file selection)"), null, name);
            return;
        }
        if (req == REQ_AUTO) {
            try {
                getContentResolver().takePersistableUriPermission(uri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (Exception e) {
                result(op, false, tx("Der Speicherort erlaubt kein dauerhaftes Schreibrecht. Bitte einen anderen Ordner wählen.", "This location does not allow permanent write access. Please choose a different folder."), null, name);
                return;
            }
            prefs.edit().putString("autoUri", uri.toString()).putString("autoName", name).apply();
        }
        io.execute(() -> {
            try {
                if (req == REQ_OPEN) {
                    result(op, true, null, read(uri), name);
                } else {
                    write(uri, content);
                    result(op, true, null, null, name);
                }
            } catch (Exception e) {
                result(op, false, String.valueOf(e.getMessage()), null, name);
            }
        });
    }

    private void write(Uri uri, String content) throws IOException {
        OutputStream out;
        try {
            out = getContentResolver().openOutputStream(uri, "wt");   // überschreiben
        } catch (Exception e) {
            out = getContentResolver().openOutputStream(uri, "w");    // Anbieter ohne "wt"
        }
        if (out == null) throw new IOException(tx("Datei lässt sich nicht schreiben", "File cannot be written"));
        try {
            out.write(content.getBytes(StandardCharsets.UTF_8));
            out.flush();
        } finally {
            out.close();
        }
    }

    private String read(Uri uri) throws IOException {
        InputStream in = getContentResolver().openInputStream(uri);
        if (in == null) throw new IOException(tx("Datei lässt sich nicht lesen", "File cannot be read"));
        try {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n, total = 0;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > MAX_READ) throw new IOException(tx("Datei ist zu groß (über 20 MB)", "File is too large (over 20 MB)"));
                b.write(buf, 0, n);
            }
            return new String(b.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            in.close();
        }
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String n = c.getString(0);
                if (n != null) return n;
            }
        } catch (Exception ignored) {
        }
        String last = uri.getLastPathSegment();
        return last == null ? "" : last;
    }

    private void result(String op, boolean ok, String err, String text, String name) {
        final JSONObject o = new JSONObject();
        try {
            o.put("op", op);
            o.put("ok", ok);
            if (err != null) o.put("err", err);
            if ("abgebrochen".equals(err)) o.put("cancelled", true);
            if (text != null) o.put("text", text);
            if (name != null) o.put("name", name);
        } catch (JSONException ignored) {
        }
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript("window.tradseeFileResult && window.tradseeFileResult(" + o + ")", null);
        });
    }

    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
    }

    private static String mime(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    /** Zurück-Taste: erst die App-Oberfläche schließen lassen (Sheets, Werkzeuge), dann beenden. */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.tradseeBack ? window.tradseeBack() : false", value -> {
            if (!"true".equals(value)) {
                finish();
            }
        });
    }

    @Override
    protected void onDestroy() {
        io.shutdown();
        net.shutdownNow();
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
