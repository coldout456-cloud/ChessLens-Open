package org.chesslens.app;

import android.app.Activity;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;
import android.content.*;
import android.content.pm.PackageManager;
import android.media.projection.MediaProjectionManager;
import android.os.*;
import android.webkit.*;
import androidx.webkit.WebViewAssetLoader;
import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

public class MainActivity extends Activity {
    private WebView web;
    private GuestClient home;
    private final ExecutorService homeIo = Executors.newSingleThreadExecutor();
    private boolean ready;
    private Intent pendingShare;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    static final String HOST="appassets.androidplatform.net";
    @Override public void onCreate(Bundle b) {
        super.onCreate(b);
        home=new GuestClient(this);
        pendingShare = getIntent();
        web = new WebView(this); setContentView(web);
        web.setWebChromeClient(new WebChromeClient());
        web.setOnApplyWindowInsetsListener((v,insets)->{if(Build.VERSION.SDK_INT>=30){android.graphics.Insets bars=insets.getInsets(android.view.WindowInsets.Type.systemBars());v.setPadding(bars.left,bars.top,bars.right,bars.bottom);}return insets;});
        WebSettings s=web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        WebViewAssetLoader loader=new WebViewAssetLoader.Builder().addPathHandler("/assets/",new WebViewAssetLoader.AssetsPathHandler(this)).build();
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
                if(!"https".equals(r.getUrl().getScheme())||!HOST.equals(r.getUrl().getHost()))return blocked();
                String p=r.getUrl().getPath();
                if(p!=null && p.matches("/frames/[0-9]{8}\\.jpg")) {
                    if(CaptureService.recording)return blocked();
                    try{return new WebResourceResponse("image/jpeg",null,new FileInputStream(new File(CaptureService.directory(MainActivity.this),p.substring(8))));}catch(Exception e){return blocked();}
                }
                if(p!=null && p.startsWith("/assets/") && (p.endsWith(".wasm")||p.endsWith(".mjs")||p.endsWith(".js")||p.endsWith(".json"))) {
                    String mime=p.endsWith(".wasm")?"application/wasm":p.endsWith(".json")?"application/json":"text/javascript";
                    try{return new WebResourceResponse(mime,p.endsWith(".wasm")?null:"UTF-8",getAssets().open(p.substring(8)));}catch(Exception e){return blocked();}
                }
                WebResourceResponse response=loader.shouldInterceptRequest(r.getUrl()); return response!=null?response:blocked();
            }
        });
        web.addJavascriptInterface(new Bridge(),"Android");
        web.loadUrl("https://"+HOST+"/assets/index.html");
    }
    private WebResourceResponse blocked(){return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));}
    private void event(String name,String value){runOnUiThread(()->{if(!isDestroyed())web.evaluateJavascript("window.nativeEvent("+JSONObject.quote(name)+","+JSONObject.quote(value)+")",null);});}
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        pendingShare=intent;
        deliverShare();
    }
    @SuppressWarnings("deprecation")
    private void deliverShare() {
        if(!ready||pendingShare==null)return;
        Intent intent=pendingShare;
        pendingShare=null;
        if(!Intent.ACTION_SEND.equals(intent.getAction()))return;
        android.net.Uri uri=intent.getParcelableExtra(Intent.EXTRA_STREAM);
        CharSequence text=intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if(uri!=null&&"content".equals(uri.getScheme())){
            io.execute(()->{
                try(InputStream input=getContentResolver().openInputStream(uri)){event("pgn",read(input,4_000_000));}
                catch(Exception e){event("message","Не удалось прочитать общий PGN. Открой файл через «Играть → Импорт из Chess.com или PGN».");}
            });
        }else if(text!=null&&text.length()<=4_000_000){event("pgn",text.toString());}
        else event("message","Передай текст партии или один файл PGN.");
    }
    @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==101){if(result==RESULT_OK&&data!=null){Intent i=new Intent(this,CaptureService.class).putExtra("result",result).putExtra("data",data);startForegroundService(i);}else event("message","Разрешение на запись не выдано");}else if(request==102&&result==RESULT_OK&&data!=null){io.execute(()->{try(InputStream in=getContentResolver().openInputStream(data.getData())){event("pgn",read(in,4_000_000));}catch(Exception e){event("message","Не удалось прочитать PGN: "+e.getMessage());}});}}
    private static String read(InputStream in,int max)throws IOException{if(in==null)throw new IOException("Empty stream");ByteArrayOutputStream o=new ByteArrayOutputStream();byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1){if(o.size()+n>max)throw new IOException("Файл слишком большой");o.write(b,0,n);}return new String(o.toByteArray(),StandardCharsets.UTF_8);}
    public final class Bridge {
        // Keep external pages isolated from the local WebView and its JS bridge.
        @JavascriptInterface public void playOnline(){
            runOnUiThread(()->{
                if(CaptureService.recording){event("message","Сначала останови запись");return;}
                android.net.Uri url=android.net.Uri.parse("https://www.chess.com/play/online");
                try {
                    List<String> candidates=new ArrayList<>();
                    Intent service=new Intent("android.support.customtabs.action.CustomTabsService");
                    for(android.content.pm.ResolveInfo provider:getPackageManager().queryIntentServices(service,0)){
                        String pkg=provider.serviceInfo.packageName;
                        Intent view=new Intent(Intent.ACTION_VIEW,url).setPackage(pkg);
                        if(view.resolveActivity(getPackageManager())!=null) candidates.add(pkg);
                    }
                    String browser=CustomTabsClient.getPackageName(MainActivity.this,candidates);
                    if(browser!=null){
                        CustomTabsIntent tab=new CustomTabsIntent.Builder().setShowTitle(true).build();
                        tab.intent.setPackage(browser);
                        tab.launchUrl(MainActivity.this,url);
                    } else {
                        startActivity(new Intent(Intent.ACTION_VIEW,url));
                    }
                } catch(ActivityNotFoundException | SecurityException ex){
                    event("browserError","Не удалось открыть Chess.com. Проверь браузер на телефоне.");
                }
            });
        }
        @JavascriptInterface public boolean hasGuest(){return !BuildConfig.GUEST_URL.isEmpty();}
        @JavascriptInterface public void homeRequest(String id,String path,String body){
            if(!id.matches("[0-9]{1,12}")) return;
            homeIo.execute(()->{
                try {event("homeOk"+id,home.post(path,body));}
                catch(IllegalStateException e){event("homeFail"+id,e.getMessage());}
                catch(Exception e){event("homeFail"+id,"Сервер недоступен. Проверь соединение или выбери разбор на телефоне.");}
            });
        }
        @JavascriptInterface public void appReady(){runOnUiThread(()->{ready=true;deliverShare();});}
        @JavascriptInterface public void sharePgn(String pgn){
            runOnUiThread(()->{
                Intent intent=new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,pgn);
                startActivity(Intent.createChooser(intent,"Поделиться PGN"));
            });
        }
        @JavascriptInterface public boolean recording(){return CaptureService.recording;}
        @JavascriptInterface public String frames(){if(CaptureService.recording)return "[]";File[] f=CaptureService.directory(MainActivity.this).listFiles((dir,n)->n.matches("[0-9]{8}\\.jpg"));JSONArray a=new JSONArray();if(f!=null){Arrays.sort(f,Comparator.comparing(File::getName));for(File x:f)a.put(x.getName());}return a.toString();}
        @JavascriptInterface public void startCapture(){runOnUiThread(()->{if(CaptureService.recording)return; if(Build.VERSION.SDK_INT>=33&&checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},103);return;} MediaProjectionManager m=(MediaProjectionManager)getSystemService(MEDIA_PROJECTION_SERVICE);startActivityForResult(m.createScreenCaptureIntent(),101);});}
        @Override public String toString(){return "ChessLens";}
        @JavascriptInterface public void stopCapture(){runOnUiThread(()->stopService(new Intent(MainActivity.this,CaptureService.class)));}
        @JavascriptInterface public void deleteFrames(){if(!CaptureService.recording)CaptureService.clear(MainActivity.this);}
        @JavascriptInterface public void openPgn(){runOnUiThread(()->{Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE);startActivityForResult(i,102);});}
        @JavascriptInterface public void fetchGames(String username,String month,String contact){
            if(!username.matches("[A-Za-z0-9_-]{1,40}")||!month.matches("[0-9]{4}/(0[1-9]|1[0-2])")||contact.length()>160||contact.contains("\n")||contact.contains("\r")){event("apiError","Проверь ник, месяц и контакт");return;}
            io.execute(()->{HttpURLConnection c=null;try{URL url=new URL("https://api.chess.com/pub/player/"+username.toLowerCase(Locale.ROOT)+"/games/"+month);c=(HttpURLConnection)url.openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(15000);c.setReadTimeout(25000);c.setRequestProperty("User-Agent","ChessLens/0.9.0 (username: "+username+"; contact: "+contact+")");int code=c.getResponseCode();if(code!=200)throw new IOException("HTTP "+code+(code==429?" — повтори позже":""));try(InputStream in=c.getInputStream()){event("games",read(in,24_000_000));}}catch(Exception e){event("apiError",e.getMessage());}finally{if(c!=null)c.disconnect();}});
        }
    }
    @Override public void onRequestPermissionsResult(int r,String[] p,int[] g){super.onRequestPermissionsResult(r,p,g);if(r==103)event("message","Нажми «Начать запись» ещё раз после выдачи разрешения на уведомления.");}
    @Override public void onBackPressed(){
        if (!ready || web==null) {super.onBackPressed();return;}
        web.evaluateJavascript("typeof window.chessBack==='function' && window.chessBack()",value->{
            if (!"true".equals(value) && !isDestroyed()) super.onBackPressed();
        });
    }
    @Override protected void onDestroy(){homeIo.shutdownNow();io.shutdownNow();web.destroy();super.onDestroy();}
}
