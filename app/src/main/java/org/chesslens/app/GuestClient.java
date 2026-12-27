package org.chesslens.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import javax.net.ssl.HttpsURLConnection;

final class GuestClient {
    private final SharedPreferences prefs;
    GuestClient(Context app) {prefs=app.getSharedPreferences("guest",Context.MODE_PRIVATE);}

    // Local installation identity, never exposed to the WebView.
    private String identity() throws IOException {
        String key=prefs.getString("session",null);
        if(key==null) {
            byte[] bytes=new byte[32];
            new SecureRandom().nextBytes(bytes);
            StringBuilder buffer=new StringBuilder();
            for(byte b:bytes) buffer.append(String.format("%02x",b & 255));
            key=buffer.toString();
            if(!prefs.edit().putString("session",key).commit()) throw new IOException();
        }
        return key;
    }

    String post(String action,String json) throws Exception {
        if(BuildConfig.GUEST_URL.isEmpty() || !Arrays.asList("list","start","status","cancel","delete").contains(action)) throw new IOException();
        HttpsURLConnection c=(HttpsURLConnection)new URL(BuildConfig.GUEST_URL+action).openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(7000);
            c.setReadTimeout(15000);
            c.setRequestMethod("POST");
            c.setRequestProperty("Content-Type","application/json");
            c.setRequestProperty("Authorization","Bearer "+identity());
            byte[] data=json.getBytes(StandardCharsets.UTF_8);
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(data.length);
            try(OutputStream out=c.getOutputStream()){out.write(data);}
            int status=c.getResponseCode();
            if(status!=200) throw new IllegalStateException(switch(status){
                case 400,413 -> "Нужна стандартная партия с результатом, до 250 полуходов. Попробуй на телефоне.";
                case 404 -> "Задание отменено или истёк срок хранения.";
                case 409 -> "Очередь заполнена или есть активная партия. Загляни в историю.";
                case 429 -> "Достигнут лимит запросов. Продолжи на телефоне.";
                default -> "Не удалось закончить разбор. Попробуй на телефоне.";
            });
            try(InputStream in=c.getInputStream(); ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buffer=new byte[8192];
                int n;
                while((n=in.read(buffer))!=-1) {
                    if(out.size()+n>4000000) throw new IOException();
                    out.write(buffer,0,n);
                }
                return out.toString("UTF-8");
            }
        } finally {c.disconnect();}
    }
}
