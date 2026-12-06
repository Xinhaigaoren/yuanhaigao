package cn.yuanhaigao.campus;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.BindException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;

/** The local game may exchange forms with one selected room. Game scripts stay in the APK. */
final class LanTransport {
    static final int DEFAULT_PORT = 18761;
    private static final int MAX_RESPONSE = 256 * 1024;
    private final LanRoomServer.Assets assets;
    private final java.io.File snowSave;
    private LanRoomServer server;
    private Socket pending;
    private InetSocketAddress target;
    private boolean closed;

    LanTransport(LanRoomServer.Assets assets) { this(assets,null); }
    LanTransport(LanRoomServer.Assets assets,java.io.File snowSave) { this.assets=assets;this.snowSave=snowSave; }

    static InetSocketAddress endpoint(String input) throws IOException {
        String raw = input == null ? "" : input.trim();
        if (raw.isEmpty() || raw.length() > 160) throw new IOException("请输入房主分享的局域网地址。");
        if (!raw.contains("://")) raw = "http://" + raw;
        try {
            URI uri = URI.create(raw);
            String host = uri.getHost(), path = uri.getRawPath();
            if (!"http".equalsIgnoreCase(uri.getScheme()) || host == null ||
                    uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null ||
                    !(path.isEmpty() || "/".equals(path) || "/index.html".equals(path))) throw new IllegalArgumentException();
            int port = uri.getPort() == -1 ? DEFAULT_PORT : uri.getPort();
            if (port < 1 || port > 65535 || !host.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}")) throw new IllegalArgumentException();
            String[] parts = host.split("\\.");
            byte[] bytes = new byte[4];
            for (int i = 0; i < 4; i++) {
                int value = Integer.parseInt(parts[i]);
                if (value > 255 || (parts[i].length() > 1 && parts[i].charAt(0) == '0')) throw new IllegalArgumentException();
                bytes[i] = (byte)value;
            }
            InetAddress ip = InetAddress.getByAddress(bytes);
            if (ip.isAnyLocalAddress() || ip.isLoopbackAddress() || ip.isMulticastAddress() ||
                    (!ip.isSiteLocalAddress() && !ip.isLinkLocalAddress() && !onLocalSubnet(bytes))) {
                throw new IllegalArgumentException();
            }
            return new InetSocketAddress(ip, port);
        } catch (IllegalArgumentException bad) {
            throw new IOException("地址无效，请使用房主显示的局域网 IPv4 地址和端口。");
        }
    }

    private static boolean physicalLan(String name) {
        return name.matches("^(wlan|wifi|wireless_|swlan|ap|softap|br|eth|en[0-9]).*");
    }

    // Campus Wi-Fi can assign public IPv4 addresses. Accept them only on a directly
    // attached Wi-Fi/Ethernet subnet. Do not use a VPN default route as an invitation.
    private static boolean onLocalSubnet(byte[] candidate) throws IOException {
        Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
        while (interfaces != null && interfaces.hasMoreElements()) {
            NetworkInterface net = interfaces.nextElement();
            if (!net.isUp() || net.isLoopback() || !physicalLan(net.getName().toLowerCase(Locale.ROOT))) continue;
            for (InterfaceAddress link : net.getInterfaceAddresses()) {
                int bits = link.getNetworkPrefixLength();
                if (!(link.getAddress() instanceof Inet4Address) || bits < 8 || bits > 32) continue;
                byte[] local = link.getAddress().getAddress();
                boolean match = true;
                for (int i = 0; i < 4 && bits > 0; i++, bits -= 8) {
                    int mask = 255 << Math.max(0,8-bits);
                    if (((candidate[i] ^ local[i]) & mask & 255) != 0) { match = false; break; }
                }
                if (match) return true;
            }
        }
        return false;
    }

    static List<String> localAddresses() throws IOException {
        LinkedHashSet<String> preferred = new LinkedHashSet<>(), other = new LinkedHashSet<>();
        Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
        while (interfaces != null && interfaces.hasMoreElements()) {
            NetworkInterface net = interfaces.nextElement();
            String name = net.getName().toLowerCase(Locale.ROOT);
            if (!net.isUp() || net.isLoopback() || name.matches("^(rmnet|v4-rmnet|ccmni|wwan|cell|ppp|tun|ipsec).*")) continue;
            for (InetAddress ip : Collections.list(net.getInetAddresses())) {
                if (!(ip instanceof Inet4Address) || (!ip.isSiteLocalAddress() && !ip.isLinkLocalAddress() && !physicalLan(name))) continue;
                (physicalLan(name) ? preferred : other).add(ip.getHostAddress());
            }
        }
        preferred.addAll(other);
        return new ArrayList<>(preferred);
    }

    static String url(InetSocketAddress endpoint) {
        return "http://" + endpoint.getAddress().getHostAddress() + ":" + endpoint.getPort();
    }

    synchronized List<String> start() throws IOException {
        if (closed) throw new IOException("联机页面已关闭。");
        List<String> ips = localAddresses();
        if (ips.isEmpty()) throw new IOException("请先连接 Wi-Fi 或开启手机热点，再创建房间。");
        if (server == null) {
        LanRoomServer candidate = new LanRoomServer(assets,snowSave);
            try {
                candidate.start(DEFAULT_PORT);
            } catch (BindException occupied) {
                candidate.close();
            candidate = new LanRoomServer(assets,snowSave);
                try { candidate.start(0); }
                catch (IOException failed) { candidate.close(); throw failed; }
            } catch (IOException failed) { candidate.close(); throw failed; }
            server = candidate;
        }
        int port = server.port();
        target = new InetSocketAddress(InetAddress.getByAddress(new byte[]{127,0,0,1}), port);
        List<String> result = new ArrayList<>();
        for (String ip : ips) result.add("http://" + ip + ":" + port);
        return result;
    }

    synchronized String connect(String address) throws IOException {
        if (closed) throw new IOException("联机页面已关闭。");
        InetSocketAddress next = endpoint(address);
        if (server != null) throw new IOException("请先关闭自己创建的房间。");
        target = next;
        return url(next);
    }

    static final class Response {
        final int status;
        final String body;
        Response(int status, String body) { this.status = status; this.body = body; }
    }

    Response request(String action, String form) throws IOException {
        if (!("join".equals(action) || "sync".equals(action) || "say".equals(action) ||
                "leave".equals(action) || "world".equals(action) || "climate".equals(action) || "live-weather".equals(action) || "snowball".equals(action) || "gamemode".equals(action))) throw new IOException("不支持此房间操作。");
        if (form == null || form.length() > 8192) throw new IOException("房间消息过长。");
        InetSocketAddress address;
        synchronized (this) {
            if (closed || target == null) throw new IOException("请先连接房间。");
            if (server != null) {
                LanRoomServer.LocalReply reply = server.localRequest(action,form);
                return new Response(reply.status,reply.body);
            }
            address = target;
        }
        try (Socket socket = new Socket()) {
            synchronized (this) {
                if (closed || target != address) throw new IOException("房间连接已关闭。");
                pending = socket;
            }
            socket.connect(address, 3800);
            socket.setSoTimeout(4500);
            return exchange(socket,address,action,form);
        } catch (SocketTimeoutException timedOut) {
            throw new IOException("房间连接超时，请检查两台设备是否在同一局域网。",timedOut);
        } catch (java.net.ConnectException unreachable) {
            throw new IOException("连不上房间，请检查地址、Wi-Fi 或热点。",unreachable);
        } finally {
            synchronized (this) { pending = null; }
        }
    }

    static Response exchange(Socket socket, InetSocketAddress address, String action, String form) throws IOException {
        byte[] bytes = form.getBytes(StandardCharsets.UTF_8);
        OutputStream out = socket.getOutputStream();
        String headers = "POST /api/" + action + " HTTP/1.1\r\nHost: " + address.getAddress().getHostAddress() +
                ":" + address.getPort() + "\r\nX-YHG-Room: 1\r\nContent-Type: application/x-www-form-urlencoded; charset=UTF-8" +
                "\r\nContent-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        out.write(bytes);
        out.flush();
        InputStream in = new BufferedInputStream(socket.getInputStream());
        String statusLine = line(in);
        if (!statusLine.matches("HTTP/1\\.[01] [0-9]{3}( .*)?")) throw new IOException("对方没有返回元海高房间数据。");
        int status = Integer.parseInt(statusLine.substring(9,12));
        int length = -1;
        String type = "";
        for (int i = 0;; i++) {
            if (i >= 32) throw new IOException("房间响应无效。");
            String header = line(in);
            if (header.isEmpty()) break;
            int colon = header.indexOf(':');
            if (colon <= 0) throw new IOException("房间响应无效。");
            String key = header.substring(0,colon), value = header.substring(colon+1).trim();
            if ("Content-Length".equalsIgnoreCase(key)) {
                if (length != -1 || !value.matches("[0-9]{1,7}")) throw new IOException("房间响应无效。");
                length = Integer.parseInt(value);
            } else if ("Content-Type".equalsIgnoreCase(key)) type = value.toLowerCase(Locale.ROOT);
        }
        if (length < 0 || length > MAX_RESPONSE || !type.startsWith("application/json")) throw new IOException("对方没有返回元海高房间数据。");
        byte[] data = new byte[length];
        int used = 0;
        while (used < length) {
            int n = in.read(data,used,length-used);
            if (n < 0) throw new EOFException("房间连接已中断。");
            used += n;
        }
        return new Response(status,new String(data,StandardCharsets.UTF_8));
    }

    private static String line(InputStream in) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        for (int i = 0; i < 2048; i++) {
            int b = in.read();
            if (b < 0) throw new EOFException("房间连接已中断。");
            if (b == '\n') return new String(bytes.toByteArray(),StandardCharsets.US_ASCII);
            if (b != '\r') bytes.write(b);
        }
        throw new IOException("房间响应无效。");
    }

    synchronized void stop() {
        if (pending != null) try { pending.close(); } catch (IOException ignored) {}
        if (server != null) { server.close(); server = null; }
        target = null;
    }

    synchronized void close() { closed = true; stop(); }
}
