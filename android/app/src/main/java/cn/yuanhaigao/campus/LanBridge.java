package cn.yuanhaigao.campus;

import android.net.Uri;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.IOException;
import java.util.List;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** A private port is delivered to the top-level APK page at the exact appassets origin. */
final class LanBridge {
    private static final Uri ORIGIN = Uri.parse("https://appassets.androidplatform.net");
    private static final String PORT_MESSAGE = "yuanhaigao-lan-v1";
    private static final String INSTALL = "(function(){"
            + "function install(e){if(e.data!=='" + PORT_MESSAGE + "'||e.ports.length!==1)return;"
            + "window.removeEventListener('message',install);const p=e.ports[0];"
            + "const send=(id,method,args)=>p.postMessage(JSON.stringify({id,method,args}));"
            + "window.YhgLan=Object.freeze({start:id=>send(id,'start',[]),connect:(id,a)=>send(id,'connect',[a]),"
            + "request:(id,action,body)=>send(id,'request',[action,body]),stop:id=>send(id,'stop',[])});"
            + "p.onmessage=m=>{const r=JSON.parse(m.data);if(typeof window.yhgLanReply==='function')window.yhgLanReply(r.id,r.ok,r.payload);};"
            + "window.dispatchEvent(new Event('yhg-lan-ready'));}window.addEventListener('message',install);})();";

    private final WebView view;
    private final LanTransport transport;
    private final ThreadPoolExecutor worker = new ThreadPoolExecutor(1,1,15,TimeUnit.SECONDS,new ArrayBlockingQueue<>(16));
    private WebMessagePort port;
    private boolean closed;

    LanBridge(WebView view, LanRoomServer.Assets assets) {
        this.view = view;
        this.transport = new LanTransport(assets,new java.io.File(view.getContext().getFilesDir(),"room-snowballs"));
        worker.allowCoreThreadTimeOut(true);
    }

    void install() {
        if (closed || port != null) return;
        WebMessagePort[] channel = view.createWebMessageChannel();
        port = channel[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback(){
            @Override public void onMessage(WebMessagePort sender, WebMessage message) {
                if (!closed) receive(message.getData());
            }
        });
        view.evaluateJavascript(INSTALL, ignored -> {
            if (!closed && port == channel[0]) view.postWebMessage(new WebMessage(PORT_MESSAGE,new WebMessagePort[]{channel[1]}),ORIGIN);
            else channel[1].close();
        });
    }

    private void receive(String text) {
        if (text == null || text.length() > 24576) return;
        try {
            JSONObject command = new JSONObject(text);
            int id = command.getInt("id");
            if (id <= 0) return;
            String method = command.getString("method");
            JSONArray args = command.getJSONArray("args");
            try { worker.execute(() -> execute(id,method,args)); }
            catch (RejectedExecutionException full) { reply(id,false,error("房间请求繁忙，请稍后重试。")); }
        } catch (JSONException ignored) { /* Only locally generated packets have a valid request ID. */ }
    }

    private void execute(int id, String method, JSONArray args) {
        try {
            JSONObject result = new JSONObject();
            boolean ok = true;
            switch (method) {
                case "start": {
                    List<String> addresses = transport.start();
                    result.put("address",addresses.get(0)).put("addresses",new JSONArray(addresses));
                    break;
                }
                case "connect": result.put("address",transport.connect(args.getString(0))); break;
                case "request": {
                    LanTransport.Response response = transport.request(args.getString(0),args.getString(1));
                    result = new JSONObject(response.body);
                    ok = response.status >= 200 && response.status < 300;
                    if (!ok) result.put("status",response.status);
                    break;
                }
                case "stop": transport.stop(); break;
                default: throw new IOException("不支持此房间操作。");
            }
            reply(id,ok,result);
        } catch (IOException network) {
            reply(id,false,error(network.getMessage() == null ? "房间连接失败。" : network.getMessage()));
        } catch (JSONException | RuntimeException bad) {
            reply(id,false,error("房间不可用，请检查地址后重试。"));
        }
    }

    private static JSONObject error(String message) {
        JSONObject object = new JSONObject();
        try { object.put("error",message); } catch (JSONException impossible) { throw new AssertionError(impossible); }
        return object;
    }

    private void reply(int id, boolean ok, JSONObject value) {
        try {
            String packet = new JSONObject().put("id",id).put("ok",ok).put("payload",value).toString();
            view.post(() -> { if (!closed && port != null) port.postMessage(new WebMessage(packet)); });
        } catch (JSONException impossible) { throw new AssertionError(impossible); }
    }

    void close() {
        if (closed) return;
        closed = true;
        if (port != null) { port.close(); port = null; }
        worker.shutdownNow();
        transport.close();
    }
}
