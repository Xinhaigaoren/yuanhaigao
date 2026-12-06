package cn.yuanhaigao.campus;

import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.CountDownLatch;

/** Desktop room host. Only this local console receives the administrator link. */
public final class DesktopRoom {
    private static final String PAGE="YuanHaiGao_Explore.html";
    private static Path findWeb() throws Exception {
        Path jar=Paths.get(DesktopRoom.class.getProtectionDomain().getCodeSource().getLocation().toURI());
        Path next=Files.isDirectory(jar)?jar:jar.getParent();
        for (Path directory : Arrays.asList(Paths.get("").toAbsolutePath(),next,next.getParent())) {
            if (directory!=null && Files.isRegularFile(directory.resolve(PAGE))) return directory.resolve(PAGE);
        }
        throw new IOException("找不到 "+PAGE+"，可将它放在开服程序旁边，或用 --web 指定文件。");
    }
    private static void run(String[] args) throws Exception {
        int port=18761;
        Path source=null;
        for (int i=0;i<args.length;i++) {
            if (args[i].equals("--help") || args[i].equals("-h")) {
                System.out.println("java -jar YuanHaiGao_LAN.jar [--web <离线HTML文件或资源目录>] [--port 18761]");
                return;
            }
            if (i+1>=args.length) throw new IllegalArgumentException("缺少参数值");
            if (args[i].equals("--port")) {
                port=Integer.parseInt(args[++i]);
                if (port<0 || port>65535) throw new IllegalArgumentException("端口应在 0 到 65535 之间");
            } else if (args[i].equals("--web")) {
                source=Paths.get(args[++i]);
            } else throw new IllegalArgumentException("未知参数 "+args[i]);
        }
        final Path web=(source==null ? findWeb() : source).toAbsolutePath().normalize();
        final boolean directory=Files.isDirectory(web);
        if (!Files.isRegularFile(directory?web.resolve("index.html"):web)) throw new IOException("找不到游戏网页："+web);
        LanRoomServer server=new LanRoomServer(name -> {
            if (!directory && !name.equals("index.html")) throw new FileNotFoundException(name);
            Path file=directory?web.resolve(name):web;
            return new FileInputStream(file.toFile());
        },(directory?web:web.getParent()).resolve("room-snowballs-"+port).toFile());
        int actual=server.start(port);
        java.lang.Runtime.getRuntime().addShutdownHook(new Thread(server::close));
        System.out.println("元海高局域网房间已开启。请保持本窗口运行，Ctrl+C 或关闭窗口可结束房间。");
        Enumeration<NetworkInterface> interfaces=NetworkInterface.getNetworkInterfaces();
        LinkedHashSet<String> privateIps=new LinkedHashSet<>(), otherIps=new LinkedHashSet<>();
        if (interfaces!=null) for (NetworkInterface nic : Collections.list(interfaces)) {
            if (!nic.isUp() || nic.isLoopback()) continue;
            for (InetAddress ip : Collections.list(nic.getInetAddresses())) {
                if (ip instanceof Inet4Address) {
                    (ip.isSiteLocalAddress() ? privateIps : otherIps).add(ip.getHostAddress());
                }
            }
        }
        privateIps.addAll(otherIps);
        String invite=privateIps.isEmpty()?"":"?invite="+privateIps.iterator().next();
        System.out.println("本机房主专用（请勿转发） http://127.0.0.1:"+actual+"/"+invite+"#host="+server.hostKey());
        for (String ip:privateIps) System.out.println("分享给同一网络的玩家 http://"+ip+":"+actual+"/?join=1");
        if (privateIps.isEmpty()) System.out.println("暂未找到局域网 IPv4 地址，请连接同一 Wi-Fi 或有线网络。");
        System.out.flush();
        new CountDownLatch(1).await();
    }
    public static void main(String[] args) {
        try { run(args); }
        catch (Exception ex) {
            System.err.println("无法开房："+ex.getMessage());
            System.exit(1);
        }
    }
}
