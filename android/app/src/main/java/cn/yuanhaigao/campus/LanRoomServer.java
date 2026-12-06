package cn.yuanhaigao.campus;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

/** Small, same-origin HTTP service for an explicitly opened campus LAN room. */
public final class LanRoomServer implements Closeable {
    public interface Assets { InputStream open(String name) throws IOException; }
    private final Assets assets;
    private final File snowSave;
    private volatile Runtime running;

    public LanRoomServer(Assets assets) { this(assets,null); }
    public LanRoomServer(Assets assets,File snowSave) { this.assets=assets; this.snowSave=snowSave; }
    private static final class Runtime {
        final ServerSocket listener;
        final RoomState room;
        final ThreadPoolExecutor requests = pool(8, 96, "campus-request");
        final ThreadPoolExecutor offSubnetRequests = pool(2, 12, "campus-off-subnet");
        final ThreadPoolExecutor downloads = pool(5, 72, "campus-download");
        final Set<Socket> sockets = Collections.newSetFromMap(new ConcurrentHashMap<Socket,Boolean>());
        final Map<InetAddress,List<InterfaceAddress>> prefixes = new ConcurrentHashMap<>();
        Runtime(ServerSocket listener,File snowSave) { this.listener=listener; this.room=new RoomState(snowSave); }
    }
    private static ThreadPoolExecutor pool(int size, int queue, String name) {
        ThreadPoolExecutor executor = new ThreadPoolExecutor(size,size,15,TimeUnit.SECONDS,
            new ArrayBlockingQueue<Runnable>(queue), r -> { Thread t=new Thread(r,name); t.setDaemon(true); return t; });
        executor.allowCoreThreadTimeOut(true);
        return executor;
    }
    public synchronized int start(int port) throws IOException {
        if (running!=null) throw new IOException("房间已在运行");
        ServerSocket listener = new ServerSocket();
        try {
            listener.setReuseAddress(true);
            listener.bind(new InetSocketAddress(port),128);
        } catch (IOException | RuntimeException e) { listener.close(); throw e; }
        Runtime rt = new Runtime(listener,snowSave);
        running=rt;
        Thread thread=new Thread(() -> accept(rt),"campus-listener");
        thread.setDaemon(true); thread.start();
        return listener.getLocalPort();
    }
    public int port() { Runtime rt=running; return rt==null ? 0 : rt.listener.getLocalPort(); }
    public String hostKey() { Runtime rt=running; return rt==null ? "" : rt.room.hostKey(); }
    private void accept(Runtime rt) {
        while (!rt.listener.isClosed()) {
            Socket client=null;
            try {
                client=rt.listener.accept();
                rt.sockets.add(client);
                if (rt.listener.isClosed()) { finish(rt,client); break; }
                boolean localPeer=isLanPeer(rt,client.getLocalAddress(),client.getInetAddress());
                client.setSoTimeout(6000); client.setTcpNoDelay(true);
                final Socket socket=client;
                (localPeer ? rt.requests : rt.offSubnetRequests).execute(() -> serve(rt,socket,localPeer));
            } catch (IOException | RejectedExecutionException ex) {
                if (client!=null) finish(rt,client);
            }
        }
    }
    private static void finish(Runtime rt, Socket socket) {
        rt.sockets.remove(socket);
        try { socket.close(); } catch (IOException ignored) { }
    }
    private static boolean isLanPeer(Runtime rt, InetAddress local, InetAddress remote) {
        byte[] peer=remote.getAddress();
        if (remote.isLoopbackAddress() || remote.isSiteLocalAddress() || remote.isLinkLocalAddress() ||
                (peer.length==16 && (peer[0]&0xfe)==0xfc)) return true;
        List<InterfaceAddress> addresses=rt.prefixes.get(local);
        if (addresses==null) {
            try {
                NetworkInterface nic=NetworkInterface.getByInetAddress(local);
                if (nic==null) return false;
                addresses=nic.getInterfaceAddresses();
                rt.prefixes.put(local,addresses);
            } catch (SocketException | SecurityException ex) { return false; }
        }
        // Some school Wi-Fi networks number their local subnet with globally routed IPs.
        for (InterfaceAddress a:addresses) {
            byte[] self=a.getAddress().getAddress();
            int bits=a.getNetworkPrefixLength();
            if (!local.equals(a.getAddress()) || self.length!=peer.length || bits<1 || bits>self.length*8) continue;
            boolean match=true;
            for (int i=0;i*8<bits && match;i++) {
                int mask=0xff << Math.max(0,(i+1)*8-bits);
                match=((self[i]^peer[i]) & mask & 0xff)==0;
            }
            if (match) return true;
        }
        return false;
    }
    @Override public synchronized void close() {
        Runtime rt=running;
        if (rt==null) return;
        running=null;
        rt.room.close();
        try { rt.listener.close(); } catch (IOException ignored) { }
        rt.requests.shutdownNow(); rt.offSubnetRequests.shutdownNow(); rt.downloads.shutdownNow();
        for (Socket s:rt.sockets) finish(rt,s);
    }
    private static RoomState.Fault bad(String message) { return new RoomState.Fault(400,"invalid",message); }
    private static void headers(OutputStream out, int status, String phrase, String type, int length) throws IOException {
        String h="HTTP/1.1 "+status+" "+phrase+"\r\nConnection: close\r\nContent-Type: "+type+
            "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n"+
            (length<0?"":"Content-Length: "+length+"\r\n")+"\r\n";
        out.write(h.getBytes(StandardCharsets.US_ASCII));
    }
    private static void json(Socket s, int status, String msg) throws IOException {
        byte[] data=msg.getBytes(StandardCharsets.UTF_8);
        OutputStream out=s.getOutputStream();
        headers(out,status,status==200?"OK":"Room request failed","application/json; charset=utf-8",data.length);
        out.write(data); out.flush();
    }
    private static void error(Socket s, RoomState.Fault ex) {
        try {
            json(s,ex.status,errorBody(ex));
        } catch (IOException ignored) {}
    }
    private static String errorBody(RoomState.Fault ex) {
        return "{\"ok\":false,\"code\":"+RoomState.quote(ex.code)+",\"error\":"+RoomState.quote(ex.getMessage())+"}";
    }
    public static final class LocalReply {
        public final int status;
        public final String body;
        private LocalReply(int status, String body) { this.status=status; this.body=body; }
    }
    /** Used only by the owning application. Guest pages reach the ordinary HTTP entry point. */
    public LocalReply localRequest(String action, String form) {
        try {
            Runtime rt=running;
            if (rt==null) throw new RoomState.Fault(401,"gone","房间已关闭");
            byte[] bytes=(form==null?"":form).getBytes(StandardCharsets.UTF_8);
            Map<String,String> q=parseForm(new ByteArrayInputStream(bytes),String.valueOf(bytes.length));
            if ("join".equals(action)) q.put("hostKey",rt.room.hostKey());
            return new LocalReply(200,rt.room.request(action,q));
        } catch (RoomState.Fault ex) { return new LocalReply(ex.status,errorBody(ex)); }
        catch (IOException ex) { return new LocalReply(400,errorBody(bad("请求格式无效"))); }
    }
    private static String[] readHeaders(InputStream in) throws IOException, RoomState.Fault {
        byte[] bytes=new byte[8192];
        for (int i=0;i<bytes.length;i++) {
            int b=in.read();
            if (b<0) throw new EOFException();
            bytes[i]=(byte)b;
            if (i>=3 && b==10 && bytes[i-1]==13 && bytes[i-2]==10 && bytes[i-3]==13) {
                return new String(bytes,0,i-3,StandardCharsets.US_ASCII).split("\r\n");
            }
        }
        throw bad("请求头过长");
    }
    private static Map<String,String> parseForm(InputStream in, String contentLength) throws IOException, RoomState.Fault {
        int length;
        try { length=Integer.parseInt(contentLength); } catch (NumberFormatException ex) { throw bad("请求长度无效"); }
        if (length<0 || length>8192) throw bad("请求过大");
        byte[] bytes=new byte[length];
        new DataInputStream(in).readFully(bytes);
        String body=new String(bytes,StandardCharsets.UTF_8);
        Map<String,String> fields=new HashMap<>();
        try {
            for (String pair:body.split("&")) {
                if (pair.isEmpty()) continue;
                int eq=pair.indexOf('=');
                if (eq<=0 || fields.size()>=24) throw bad("表单无效");
                String key=URLDecoder.decode(pair.substring(0,eq),"UTF-8");
                String value=URLDecoder.decode(pair.substring(eq+1),"UTF-8");
                if (fields.put(key,value)!=null) throw bad("重复字段");
            }
        } catch (IllegalArgumentException ex) { throw bad("表单编码无效"); }
        return fields;
    }
    // Invite links name a local interface directly. Do not serve a foreign DNS name.
    private static boolean isLocalHost(Socket socket, String host) {
        if (host==null) return false;
        String ip=socket.getLocalAddress().getHostAddress().toLowerCase(Locale.ROOT);
        int scope=ip.indexOf('%');
        if (scope>=0) ip=ip.substring(0,scope);
        String port=socket.getLocalPort()==80?"":":"+socket.getLocalPort();
        String ipName=ip.contains(":")?"["+ip+"]":ip;
        if (host.equalsIgnoreCase(ipName+port) || socket.getLocalAddress().isLoopbackAddress() &&
            (host.equalsIgnoreCase("localhost"+port) || host.equalsIgnoreCase("[::1]"+port))) return true;
        // Compare compressed IPv6 literals without performing a DNS lookup.
        if (host.startsWith("[") && host.endsWith("]"+port)) {
            String literal=host.substring(1,host.lastIndexOf(']'));
            if (literal.matches("[0-9a-fA-F:]+")) {
                try { return InetAddress.getByName(literal).equals(socket.getLocalAddress()); }
                catch (UnknownHostException ignored) { }
            }
        }
        return false;
    }
    private void serve(Runtime rt, Socket socket, boolean localPeer) {
        boolean transferred=false;
        try {
            InputStream in=new BufferedInputStream(socket.getInputStream(),4096);
            String[] lines=readHeaders(in);
            String[] request=lines[0].split(" ",3);
            if (request.length!=3 || !request[1].startsWith("/")) throw bad("请求无效");
            Map<String,String> h=new HashMap<>();
            for (int i=1;i<lines.length;i++) {
                int colon=lines[i].indexOf(':');
                if (colon<1) throw bad("请求头无效");
                String name=lines[i].substring(0,colon).trim().toLowerCase(Locale.ROOT);
                if (h.put(name,lines[i].substring(colon+1).trim())!=null &&
                    (name.equals("host") || name.equals("content-length") || name.equals("origin"))) throw bad("重复请求头");
            }
            String host=h.get("host");
            if (!isLocalHost(socket,host)) throw new RoomState.Fault(403,"denied","请使用房主提供的局域网地址");
            String path=request[1].split("\\?",2)[0];
            if (!localPeer) {
                String message="设备不在房主允许的局域网网段。请让电脑连接房主手机的热点，在手机上关闭并重开房间，再用新复制的地址加入。";
                if (path.startsWith("/api/")) throw new RoomState.Fault(403,"denied",message);
                byte[] body=message.getBytes(StandardCharsets.UTF_8);
                OutputStream out=socket.getOutputStream();
                headers(out,403,"Forbidden","text/plain; charset=utf-8",body.length);
                if (!request[0].equals("HEAD")) out.write(body);
                out.flush();
                return;
            }
            if (path.startsWith("/api/")) {
                if (!request[0].equals("POST")) throw new RoomState.Fault(405,"invalid","需要 POST");
                String origin=h.get("origin"), type=h.get("content-type");
                if (!"1".equals(h.get("x-yhg-room")) || (origin!=null && !origin.equalsIgnoreCase("http://"+host)))
                    throw new RoomState.Fault(403,"denied","请在本房间页面操作");
                if (type==null || !type.split(";",2)[0].trim().equalsIgnoreCase("application/x-www-form-urlencoded") ||
                    h.containsKey("transfer-encoding")) throw bad("请求格式无效");
                Map<String,String> q=parseForm(in,h.get("content-length"));
                json(socket,200,rt.room.request(path.substring(5),q));
            } else {
                final String file=path.equals("/")?"index.html":path.substring(1);
                if (!(request[0].equals("GET") || request[0].equals("HEAD")) ||
                    !(file.equals("index.html") || file.equals("campus.glb") || file.equals("student.glb")))
                    throw new RoomState.Fault(404,"invalid","资源不存在");
                final boolean head=request[0].equals("HEAD");
                // Large model transfers must not occupy the pool that handles player input.
                rt.downloads.execute(() -> {
                    try (InputStream data=assets.open(file)) {
                        if (data==null) throw new FileNotFoundException();
                        OutputStream out=socket.getOutputStream();
                        headers(out,200,"OK",file.equals("index.html")?"text/html; charset=utf-8":"model/gltf-binary",-1);
                        if (!head) {
                            byte[] buf=new byte[32768];
                            for(int n;(n=data.read(buf))!=-1;) out.write(buf,0,n);
                        }
                        out.flush();
                    } catch (FileNotFoundException ex) { error(socket,new RoomState.Fault(404,"invalid","资源不存在")); }
                    catch (IOException ignored) {}
                    finally { finish(rt,socket); }
                });
                transferred=true;
            }
        } catch (RoomState.Fault ex) { error(socket,ex); }
        catch (RejectedExecutionException ex) { error(socket,new RoomState.Fault(503,"limited","房间繁忙，请重试")); }
        catch (IOException ignored) {}
        finally { if (!transferred) finish(rt,socket); }
    }
}
