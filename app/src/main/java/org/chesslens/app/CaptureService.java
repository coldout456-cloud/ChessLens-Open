package org.chesslens.app;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.hardware.display.*;
import android.media.*;
import android.media.projection.*;
import android.os.*;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import java.io.*;
import java.nio.ByteBuffer;

public class CaptureService extends Service {
    static volatile boolean recording=false;
    private MediaProjection projection; private VirtualDisplay display; private ImageReader reader;
    private HandlerThread thread; private Handler handler; private long last=0; private int count=0;
    private volatile boolean closing=false; private int density;
    static File directory(Context c){File f=new File(c.getFilesDir(),"frames");f.mkdirs();return f;}
    static void clear(Context c){File[] files=directory(c).listFiles();if(files!=null)for(File f:files)f.delete();}
    @Override public IBinder onBind(Intent i){return null;}
    @Override public int onStartCommand(Intent i,int flags,int id){
        if(i==null||"STOP".equals(i.getAction())){stopSelf();return START_NOT_STICKY;}
        if(recording)return START_NOT_STICKY;
        NotificationManager nm=getSystemService(NotificationManager.class);nm.createNotificationChannel(new NotificationChannel("record","Запись шахматной партии",NotificationManager.IMPORTANCE_LOW));
        PendingIntent stop=PendingIntent.getService(this,1,new Intent(this,CaptureService.class).setAction("STOP"),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent open=PendingIntent.getActivity(this,2,new Intent(this,MainActivity.class),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        startForeground(1,new Notification.Builder(this,"record").setSmallIcon(android.R.drawable.ic_menu_camera).setContentTitle("ChessLens — запись экрана").setContentText("Анализ только после остановки. Нажми для открытия приложения.").setOngoing(true).setContentIntent(open).addAction(new Notification.Action.Builder(null,"Остановить",stop).build()).build());
        try{
            clear(this); recording=true; thread=new HandlerThread("chess-capture");thread.start();handler=new Handler(thread.getLooper());
            Intent data=i.getParcelableExtra("data");projection=getSystemService(MediaProjectionManager.class).getMediaProjection(i.getIntExtra("result",Activity.RESULT_CANCELED),data);
            if(projection==null)throw new IllegalStateException("No projection");
            projection.registerCallback(new MediaProjection.Callback(){@Override public void onStop(){stopSelf();}@Override public void onCapturedContentResize(int w,int h){if(!closing&&display!=null)resize(w,h);}},handler);
            DisplayMetrics dm=new DisplayMetrics();((WindowManager)getSystemService(WINDOW_SERVICE)).getDefaultDisplay().getRealMetrics(dm);density=dm.densityDpi;
            int[] size=scale(dm.widthPixels,dm.heightPixels);reader=createReader(size[0],size[1]);
            display=projection.createVirtualDisplay("ChessLens",size[0],size[1],density,DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,reader.getSurface(),null,handler);
        }catch(Exception e){stopSelf();}
        return START_NOT_STICKY;
    }
    private int[] scale(int w,int h){double r=Math.min(1,900.0/Math.max(w,h));return new int[]{Math.max(1,(int)(w*r)),Math.max(1,(int)(h*r))};}
    private ImageReader createReader(int w,int h){ImageReader r=ImageReader.newInstance(w,h,PixelFormat.RGBA_8888,2);r.setOnImageAvailableListener(this::capture,handler);return r;}
    private void resize(int w,int h){try{int[] s=scale(w,h);if(reader.getWidth()==s[0]&&reader.getHeight()==s[1])return;ImageReader old=reader;reader=createReader(s[0],s[1]);display.resize(s[0],s[1],density);display.setSurface(reader.getSurface());old.close();}catch(Exception e){stopSelf();}}
    private void capture(ImageReader source){try(Image image=source.acquireLatestImage()){
        if(image==null||closing)return;long now=SystemClock.elapsedRealtime();if(now-last<450)return;last=now;
        if(directory(this).getUsableSpace()<100_000_000){stopSelf();return;}
        Image.Plane p=image.getPlanes()[0];ByteBuffer buffer=p.getBuffer();int w=image.getWidth(),h=image.getHeight();int padded=p.getRowStride()/p.getPixelStride();
        Bitmap full=Bitmap.createBitmap(padded,h,Bitmap.Config.ARGB_8888);
        if(buffer.remaining()<full.getByteCount()){ByteBuffer copy=ByteBuffer.allocate(full.getByteCount());copy.put(buffer);copy.rewind();buffer=copy;}
        full.copyPixelsFromBuffer(buffer);Bitmap b=Bitmap.createBitmap(full,0,0,w,h);
        File f=new File(directory(this),String.format(java.util.Locale.US,"%08d.jpg",count++));try(FileOutputStream out=new FileOutputStream(f)){b.compress(Bitmap.CompressFormat.JPEG,82,out);}finally{if(b!=full)b.recycle();full.recycle();}
    }catch(Exception ignored){}}
    @Override public void onDestroy(){closing=true;if(handler!=null){handler.post(()->{if(display!=null)display.release();if(reader!=null)reader.close();if(projection!=null)projection.stop();recording=false;thread.quitSafely();});}else recording=false;stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();}
}
