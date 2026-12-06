package cn.yuanhaigao.campus;

import java.io.File;
import java.io.IOException;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.Calendar;
import java.util.TimeZone;

/** Authority for one LAN room, shared by the Android and desktop hosts. */
final class RoomState {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final long IDLE_MS = 70000;
    private final String hostKey = secret(), roomId = secret().substring(0, 6);
    private final Map<String, Player> sessions = new LinkedHashMap<>();
    private final Map<String, Player> byId = new HashMap<>();
    private final ArrayDeque<Message> history = new ArrayDeque<>();
    private final Set<String> openDoors = new LinkedHashSet<>();
    private final RoomFireworks fireworks = new RoomFireworks();
    private String mode = "real", board = "", ownerToken;
    private String season = "auto", weather = "auto";
    private long climateRevision;
    private LiveWeather liveWeather;
    private final Map<String, Snowball> snowballs = new LinkedHashMap<>();
    private final RoomSnowStore snowStore;
    private long snowballsRevision, nextSnowball=1, lastSnowSave;
    private boolean snowDirty, snowSaveFailed, closed;
    private long snowCalendarNow = Long.MIN_VALUE, snowCalendarNext;
    private boolean snowCalendarWinter;
    private final long started = System.nanoTime();
    private long epoch = System.currentTimeMillis(), nextId = 1, seq = 0, lastSweep, revision, playersVersion;

    static final class Fault extends Exception {
        final int status;
        final String code;
        Fault(int status, String code, String message) { super(message); this.status = status; this.code = code; }
    }
    private static final class Player {
        String id, token, name, color, avatarJson, movement = "idle";
        final RoomFireworks.Bag bag = new RoomFireworks.Bag();
        boolean admin, placed;
        double x, y, z, yaw;
        long lastSeen, lastPoll, chatRefill, lastWorld, lastSnowAction, modeRevision;
        double chatCredit = 5;
    }
    private static final class Message {
        final long seq;
        final String json;
        Message(long seq, String json) { this.seq = seq; this.json = json; }
    }
    static final class Snowball {
        String id, owner, holder = "";
        double x, y, z, radius = .18;
        long moved;
    }
    RoomState() { this(null); }
    RoomState(File saveBase) {
        snowStore=saveBase==null?null:new RoomSnowStore(saveBase);
        if (snowStore!=null) {
            snowStore.load(snowballs);
            for (Snowball ball:snowballs.values()) {
                nextSnowball=Math.max(nextSnowball,1+Long.parseLong(ball.id.substring(5)));
                nextId=Math.max(nextId,1+Long.parseLong(ball.owner));
            }
        }
    }
    private void saveSnow(long now, boolean force) {
        if (snowStore==null || !snowDirty || (!force && now-lastSnowSave<1800)) return;
        lastSnowSave=now;
        try { snowStore.save(snowballs.values()); snowDirty=false; snowSaveFailed=false; }
        catch (IOException ex) {
            if (!snowSaveFailed) System.err.println("雪球存档暂时无法写入："+ex.getMessage());
            snowSaveFailed=true;
        }
    }
    synchronized void close() { closed=true; saveSnow(elapsed(),true); }
    private static final class LiveWeather {
        int code;
        String condition;
        double tempC, cloudCover, precipitation, windSpeed, windDirection;
        long observedAt, fetchedAt;
        String json() {
            return "{\"provider\":\"open-meteo\",\"location\":\"hailin\",\"condition\":"+quote(condition)+
                ",\"code\":"+code+",\"tempC\":"+tempC+",\"cloudCover\":"+cloudCover+
                ",\"precipitation\":"+precipitation+",\"windSpeed\":"+windSpeed+",\"windDirection\":"+windDirection+
                ",\"observedAt\":"+observedAt+",\"fetchedAt\":"+fetchedAt+"}";
        }
    }
    private static String secret() {
        final char[] alphabet = "0123456789abcdef".toCharArray();
        byte[] bytes = new byte[24];
        RANDOM.nextBytes(bytes);
        StringBuilder out = new StringBuilder(48);
        for (byte b : bytes) out.append(alphabet[(b & 255) >>> 4]).append(alphabet[b & 15]);
        return out.toString();
    }
    static String quote(String text) {
        StringBuilder out = new StringBuilder(text.length()+2).append('"');
        for (int i=0; i<text.length(); i++) {
            char c=text.charAt(i);
            if (c == '"' || c == '\\') out.append('\\');
            if (c < 32) out.append(' ');
            else out.append(c);
        }
        return out.append('"').toString();
    }
    private static String clean(String value, int max) {
        if (value == null) return "";
        StringBuilder out = new StringBuilder();
        for (int i=0, n=0; i<value.length() && n<max;) {
            int cp = value.codePointAt(i);
            i += Character.charCount(cp);
            if (cp < 32 || cp == 127 || cp == 0x2028 || cp == 0x2029) cp=' ';
            if ((cp >= 0x202a && cp <= 0x202e) || (cp>=0x2066 && cp<=0x2069) || cp == 0x200b) continue;
            out.appendCodePoint(cp);
            n++;
        }
        return out.toString().trim();
    }
    private static String nickname(String s) {
        String n = clean(s, 48);
        return n.isEmpty() ? "海高同学" : n;
    }
    private static String badge(String s) {
        return "green".equals(s) || "red".equals(s) ? s : "blue";
    }
    private static String avatar(Player p) {
        return "{\"id\":"+quote(p.id)+",\"nickname\":"+quote(p.name)+",\"color\":"+quote(p.color)+
            ",\"admin\":"+p.admin+",\"x\":"+p.x+",\"y\":"+p.y+",\"z\":"+p.z+",\"yaw\":"+p.yaw+
            ",\"movement\":"+quote(p.movement)+",\"held\":"+quote(p.bag.held)+",\"mode\":"+quote(p.bag.gameMode)+"}";
    }
    private void push(String kind, Player p, String text) {
        long id = ++seq;
        String json = "{\"seq\":"+id+",\"id\":"+quote(p==null?"":p.id)+",\"nickname\":"+
            quote(p==null?"房间":p.name)+",\"kind\":"+quote(kind)+",\"text\":"+quote(text)+"}";
        history.addLast(new Message(id, json));
        while (history.size()>100) history.removeFirst();
    }
    private void remove(Player p, String notice) {
        if (fireworks.clear(p.id, elapsed())) revision++;
        releaseSnowballs(p.id, elapsed());
        sessions.remove(p.token);
        byId.remove(p.id);
        if (p.placed) playersVersion++;
        if (p.admin) ownerToken = null;
        push("system", null, p.name + "（#" + p.id + "）" + notice);
    }
    private void expire(long now) {
        if (fireworks.clear(null,now)) revision++;
        expireSnowballs(now);
        if (now-lastSweep<1500) return;
        lastSweep=now;
        Iterator<Player> iter = sessions.values().iterator();
        while (iter.hasNext()) {
            Player p=iter.next();
            if (now-p.lastSeen < IDLE_MS) continue;
            iter.remove();
            byId.remove(p.id);
            if (fireworks.clear(p.id,now)) revision++;
            releaseSnowballs(p.id,now);
            if (p.placed) playersVersion++;
            if (p.admin) ownerToken=null;
            push("system", null, p.name+"（#"+p.id+"）已离线");
        }
    }
    String hostKey() { return hostKey; }
    private String timeJson() {
        return "{\"mode\":"+quote(mode)+",\"epoch\":"+epoch+"}";
    }
    private String climateJson() {
        return "{\"season\":"+quote(season)+",\"weather\":"+quote(weather)+",\"revision\":"+climateRevision+
            ",\"live\":"+(!"live".equals(weather) || liveWeather==null?"null":liveWeather.json())+"}";
    }
    private static boolean validGameMode(String value) {
        return "normal".equals(value) || "infinite".equals(value) || "spectator".equals(value);
    }
    private static String gameModeJson(Player p) {
        return "{\"mode\":"+quote(p.bag.gameMode)+",\"revision\":"+p.modeRevision+"}";
    }
    private String gameModeReply(Player p,String notice) {
        return "{\"ok\":true,\"gameModesVersion\":1,\"gameMode\":"+gameModeJson(p)+","+p.bag.fields()+
            (notice==null?"":",\"notice\":"+quote(notice))+"}";
    }
    private String gameMode(Player p,String mode,String target) throws Fault {
        if (!p.admin) throw new Fault(403,"denied","游戏模式由房主设置");
        if (!validGameMode(mode)) throw new Fault(400,"invalid","模式可选 normal、infinite 或 spectator");
        Player who=target==null || target.isEmpty() || "@s".equals(target) || "@p".equals(target) ? p :
            byId.get(target.startsWith("#")?target.substring(1):target);
        if (who==null) throw new Fault(404,"invalid","找不到这位玩家");
        if (who.bag.setGameMode(mode)) {
            who.modeRevision++;
            releaseSnowballs(who.id,elapsed());
            if (who.placed) { who.avatarJson=avatar(who);playersVersion++; }
        }
        return gameModeReply(p,"已设置 "+who.name+"（#"+who.id+"）为"+
            ("normal".equals(mode)?"正常模式":"infinite".equals(mode)?"无限物资模式":"旁观模式"));
    }
    // The same preset calendar as climate-state.js: Beijing Nov-Feb is winter.
    // Cache until the next month (or a backwards clock jump), not per packet.
    private boolean snowWinter() {
        if (!"auto".equals(season)) return "winter".equals(season);
        long wall=System.currentTimeMillis();
        if (wall<snowCalendarNow || wall>=snowCalendarNext) {
            Calendar calendar=Calendar.getInstance(TimeZone.getTimeZone("GMT+08:00"));
            calendar.setTimeInMillis(wall);
            int month=calendar.get(Calendar.MONTH)+1;
            snowCalendarWinter=month<=2 || month>=11;
            calendar.set(Calendar.DAY_OF_MONTH,1);
            calendar.set(Calendar.HOUR_OF_DAY,0); calendar.set(Calendar.MINUTE,0);
            calendar.set(Calendar.SECOND,0); calendar.set(Calendar.MILLISECOND,0);
            calendar.add(Calendar.MONTH,1); snowCalendarNext=calendar.getTimeInMillis();
        }
        snowCalendarNow=wall;
        return snowCalendarWinter;
    }
    private void releaseSnowballs(String player,long now) {
        for (Snowball ball:snowballs.values()) if (player.equals(ball.holder)) {
            ball.holder=""; snowballsRevision++; saveSnow(now,true);
        }
    }
    private void expireSnowballs(long now) {
        boolean winter=snowWinter();
        for (Snowball ball:snowballs.values()) {
            if (!ball.holder.isEmpty()) {
                Player holder=byId.get(ball.holder);
                if (!winter || holder==null || now-ball.moved>2500 || !"none".equals(holder.bag.held) ||
                        "air".equals(holder.movement) || Math.hypot(ball.x-holder.x,ball.z-holder.z)>5 ||
                        Math.abs(ball.y-holder.y)>1) {
                    ball.holder=""; snowballsRevision++; saveSnow(now,true);
                }
            }
        }
        saveSnow(now,false);
    }
    private void snowClear(Snowball moving,double x,double y,double z,double radius) throws Fault {
        double ax=moving==null?x:moving.x, az=moving==null?z:moving.z;
        double dx=x-ax, dz=z-az, length=dx*dx+dz*dz;
        for (Snowball other:snowballs.values()) {
            if (other==moving || Math.abs(other.y-y)>2*(radius+other.radius)) continue;
            double t=length==0?0:Math.max(0,Math.min(1,((other.x-ax)*dx+(other.z-az)*dz)/length));
            if (Math.hypot(other.x-ax-t*dx,other.z-az-t*dz)<radius+other.radius+.015)
                throw new Fault(409,"busy","旁边已有雪球，请换个位置");
        }
    }
    private String snowballsJson() {
        StringBuilder out=new StringBuilder(64+snowballs.size()*115);
        out.append("{\"revision\":").append(snowballsRevision).append(",\"balls\":[");
        boolean first=true;
        for (Snowball ball:snowballs.values()) {
            if (!first) out.append(','); first=false;
            out.append("{\"id\":").append(quote(ball.id)).append(",\"owner\":").append(quote(ball.owner))
                .append(",\"holder\":").append(quote(ball.holder)).append(",\"x\":").append(ball.x)
                .append(",\"y\":").append(ball.y).append(",\"z\":").append(ball.z)
                .append(",\"radius\":").append(ball.radius).append('}');
        }
        return out.append("]}").toString();
    }
    private String snowballReply() {
        return "{\"ok\":true,\"snowballsVersion\":2,\"snowballs\":"+snowballsJson()+"}";
    }
    private static double snowCoordinate(String value,double bound) throws Fault {
        return coordinate(value,bound,1000);
    }
    private void snowPlayerReady(Player p) throws Fault {
        if ("spectator".equals(p.bag.gameMode)) throw new Fault(403,"denied","旁观模式不能滚雪球");
        if (!snowWinter()) throw new Fault(409,"season","冬季积雪时才能滚雪球");
        if (!p.placed || "air".equals(p.movement) || !"none".equals(p.bag.held))
            throw new Fault(409,"invalid","请先空手站稳再滚雪球");
    }
    private static void snowNear(Player p,double x,double y,double z) throws Fault {
        if (Math.hypot(x-p.x,z-p.z)>5 || Math.abs(y-p.y)>1 ||
                !FireworkGround.canReach(p.x,p.y+.53,p.z,x,y+.28,z))
            throw new Fault(400,"invalid","雪球离角色太远");
    }
    private String snowball(Player p,Map<String,String> q,long now) throws Fault {
        String kind=q.get("kind");
        if ("release".equals(kind)) {
            String id=q.get("id");
            if (id==null || id.isEmpty()) { releaseSnowballs(p.id,now); return snowballReply(); }
            Snowball ball=snowballs.get(id);
            if (ball!=null && p.id.equals(ball.holder)) {
                // Finish the last predicted fraction of a step when it is safe.
                // Even malformed or obsolete coordinates must not trap a holder.
                if (q.containsKey("x") && q.containsKey("y") && q.containsKey("z")) {
                    try { snowPlayerReady(p); moveSnowball(p,ball,q,now); }
                    catch (Fault ignored) { /* Leave the last authoritative point. */ }
                }
                ball.holder=""; snowballsRevision++; saveSnow(now,true);
            }
            return snowballReply();
        }
        if (!"create".equals(kind) && !"claim".equals(kind) && !"move".equals(kind))
            throw new Fault(400,"invalid","未知雪球操作");
        snowPlayerReady(p);
        long minimum="move".equals(kind)?90:250;
        if (p.lastSnowAction!=0 && now-p.lastSnowAction<minimum)
            throw new Fault(429,"limited","雪球操作太快，请稍候");
        Snowball held=null;
        for (Snowball ball:snowballs.values()) if (p.id.equals(ball.holder)) { held=ball; break; }
        if ("create".equals(kind)) {
            if (held!=null) return snowballReply();
            double x=snowCoordinate(q.get("x"),2048),y=snowCoordinate(q.get("y"),512),z=snowCoordinate(q.get("z"),2048);
            snowNear(p,x,y,z);
            if (!FireworkGround.canPlace(x,y,z)) throw new Fault(400,"invalid","请在室外平坦积雪处开始");
            if (snowballs.size()>=RoomSnowStore.LIMIT) throw new Fault(409,"full","场上雪球已满，请接着滚附近的雪球");
            snowClear(null,x,y,z,.18);
            Snowball ball=new Snowball();ball.id="snow-"+nextSnowball++;ball.owner=p.id;
            ball.x=x;ball.y=y;ball.z=z;ball.holder=p.id;ball.moved=now;
            snowballs.put(ball.id,ball);p.lastSnowAction=now;snowballsRevision++;
            snowDirty=true;saveSnow(now,true);
            return snowballReply();
        }
        Snowball ball=snowballs.get(q.get("id"));
        if (ball==null) throw new Fault(404,"gone","雪球已经离开了这里");
        if ("claim".equals(kind)) {
            if (held!=null && held!=ball) throw new Fault(409,"busy","请先放下当前雪球");
            if (!ball.holder.isEmpty() && !p.id.equals(ball.holder)) throw new Fault(409,"busy","另一位同学正在滚这个雪球");
            snowNear(p,ball.x,ball.y,ball.z);
            boolean changed=!p.id.equals(ball.holder);
            ball.holder=p.id;ball.moved=now;p.lastSnowAction=now;
            if (changed) snowballsRevision++;
            return snowballReply();
        }
        if (!p.id.equals(ball.holder)) throw new Fault(403,"denied","请先接手这个雪球");
        if (moveSnowball(p,ball,q,now)) { snowballsRevision++; saveSnow(now,false); }
        return snowballReply();
    }
    private boolean moveSnowball(Player p,Snowball ball,Map<String,String> q,long now) throws Fault {
        double x=snowCoordinate(q.get("x"),2048),y=snowCoordinate(q.get("y"),512),z=snowCoordinate(q.get("z"),2048);
        if (q.containsKey("radius")) {
            double reported=snowCoordinate(q.get("radius"),.85);
            if (reported<.18) throw new Fault(400,"invalid","雪球尺寸无效");
        }
        snowNear(p,x,y,z);
        double distance=Math.hypot(x-ball.x,z-ball.z),seconds=Math.max(0,(now-ball.moved)/1000.0);
        if (distance>7*seconds+.12 || Math.abs(y-ball.y)>.18 || !FireworkGround.canPlace(x,y,z) ||
                !FireworkGround.canReach(ball.x,ball.y+.28,ball.z,x,y+.28,z))
            throw new Fault(400,"invalid","请沿着积雪地面推动雪球");
        boolean changed=ball.x!=x || ball.y!=y || ball.z!=z;
        double radius=Math.min(.85,Math.cbrt(ball.radius*ball.radius*ball.radius+distance*.004));
        if (changed) { snowClear(ball,x,y,z,radius); snowDirty=true; }
        if (distance>0) ball.radius=radius;
        ball.x=x;ball.y=y;ball.z=z;ball.moved=now;p.lastSnowAction=now;
        return changed;
    }
    private String climateReply(String message) {
        return "{\"ok\":true,\"climateVersion\":1,\"liveWeatherVersion\":1,\"now\":"+System.currentTimeMillis()+",\"climate\":"+climateJson()+
                ",\"snowballsVersion\":2,\"snowballs\":"+snowballsJson()+
                (message == null ? "" : ",\"notice\":"+quote(message))+"}";
    }
    private static boolean validSeason(String value) {
        return "auto".equals(value) || "spring".equals(value) || "summer".equals(value) ||
                "autumn".equals(value) || "winter".equals(value);
    }
    private static boolean validWeather(String value) {
        return "auto".equals(value) || "clear".equals(value) || "snow".equals(value) || "live".equals(value);
    }
    private static String liveCondition(int code) {
        switch(code) {
            case 0: case 1: return "clear";
            case 2: case 3: return "cloudy";
            case 45: case 48: return "fog";
            case 51: case 53: case 55: case 56: case 57: case 61: case 63: case 65:
            case 66: case 67: case 80: case 81: case 82: return "rain";
            case 71: case 73: case 75: case 77: case 85: case 86: return "snow";
            case 95: case 96: case 99: return "thunderstorm";
            default: return null;
        }
    }
    private static double liveNumber(Map<String,String> q,String key,double min,double max) throws Fault {
        String raw=q.get(key);
        try {
            if (raw==null || raw.length()>48 || raw.trim().isEmpty()) throw new NumberFormatException();
            double value=Double.parseDouble(raw);
            if (Double.isNaN(value) || Double.isInfinite(value) || value<min || value>max) throw new NumberFormatException();
            return value;
        } catch (NumberFormatException bad) { throw new Fault(400,"invalid","实时天气数据无效"); }
    }
    private static long liveTime(Map<String,String> q,String key,long now) throws Fault {
        String raw=q.get(key);
        try {
            if (raw==null || !raw.matches("[0-9]{13,16}")) throw new NumberFormatException();
            long value=Long.parseLong(raw);
            if (value<1577836800000L || value>now+3600000L || value<now-7200000L) throw new NumberFormatException();
            return value;
        } catch (NumberFormatException bad) { throw new Fault(400,"invalid","实时天气时间过旧或无效"); }
    }
    private String publishLiveWeather(Player p,Map<String,String> q) throws Fault {
        if (!p.admin) throw new Fault(403,"denied","实时天气由房主获取并同步");
        if (!"live".equals(weather)) throw new Fault(409,"mode","请先选择海林实时天气");
        int size=0;
        for (Map.Entry<String,String> entry:q.entrySet()) {
            size+=entry.getKey().length()+(entry.getValue()==null?0:entry.getValue().length());
            if (size>2048 || q.size()>16) throw new Fault(400,"invalid","实时天气数据过大");
        }
        if (!"open-meteo".equals(q.get("provider")) || !"hailin".equals(q.get("location")))
            throw new Fault(400,"invalid","实时天气来源无效");
        LiveWeather next=new LiveWeather();
        double code=liveNumber(q,"code",0,99);
        if (code!=Math.floor(code)) throw new Fault(400,"invalid","实时天气代码无效");
        next.code=(int)code;next.condition=liveCondition(next.code);
        if (next.condition==null || !next.condition.equals(q.get("condition")))
            throw new Fault(400,"invalid","实时天气代码与类型不符");
        next.tempC=liveNumber(q,"tempC",-100,80);
        next.cloudCover=liveNumber(q,"cloudCover",0,100);
        next.precipitation=liveNumber(q,"precipitation",0,500);
        next.windSpeed=liveNumber(q,"windSpeed",0,120);
        next.windDirection=liveNumber(q,"windDirection",0,360);
        long now=System.currentTimeMillis();
        next.observedAt=liveTime(q,"observedAt",now);next.fetchedAt=liveTime(q,"fetchedAt",now);
        if (next.fetchedAt<next.observedAt-3600000L) throw new Fault(400,"invalid","实时天气时间无效");
        if (liveWeather!=null && (next.observedAt<liveWeather.observedAt || next.fetchedAt<liveWeather.fetchedAt))
            throw new Fault(409,"outdated","忽略较旧的实时天气结果");
        if (liveWeather==null || !next.json().equals(liveWeather.json())) {liveWeather=next;climateRevision++;}
        return climateReply(null);
    }
    private String climate(Player p,String nextSeason,String nextWeather) throws Fault {
        if (!p.admin) throw new Fault(403,"denied","季节和天气由房主统一设置");
        if (nextSeason == null && nextWeather == null) throw new Fault(400,"invalid","请选择季节或天气");
        String s=nextSeason == null ? season : nextSeason;
        String w=nextWeather == null ? weather : nextWeather;
        // Validate both before committing either. Repeating a complete setting is idempotent.
        if (!validSeason(s) || !validWeather(w)) throw new Fault(400,"invalid","季节或天气无效");
        if (!season.equals(s) || !weather.equals(w)) { season=s; weather=w; climateRevision++; }
        expireSnowballs(elapsed());
        return climateReply("校园季节和天气已更新；飘雪仅在冬季出现");
    }
    private String join(Map<String,String> q, long now) throws Fault {
        String key=q.get("hostKey");
        boolean admin=key!=null && !key.isEmpty() && hostKey.equals(key);
        if (key!=null && !key.isEmpty() && !admin) throw new Fault(403,"denied","房主凭据无效");
        if (admin && ownerToken!=null) remove(sessions.get(ownerToken), "已重新连接");
        if (sessions.size() >= (admin || ownerToken!=null ? 50 : 49))
            throw new Fault(409,"full","房间已满，最多容纳 50 人（含房主）");
        Player p=new Player();
        p.id=String.valueOf(nextId++); p.token=secret(); p.admin=admin;
        p.name=nickname(q.get("nickname")); p.color=badge(q.get("color")); p.lastSeen=p.chatRefill=now;
        sessions.put(p.token,p);
        byId.put(p.id,p);
        if (admin) ownerToken=p.token;
        push("system",null,p.name+"（#"+p.id+"）加入了房间");
        return "{\"ok\":true,\"id\":"+quote(p.id)+",\"token\":"+quote(p.token)+",\"admin\":"+admin+
            ",\"room\":"+quote(roomId)+",\"itemsVersion\":6,\"climateVersion\":1,\"liveWeatherVersion\":1,\"now\":"+System.currentTimeMillis()+
            ",\"time\":"+timeJson()+",\"climate\":"+climateJson()+
            ",\"snowballsVersion\":2,\"snowballs\":"+snowballsJson()+
            ",\"gameModesVersion\":1,\"gameMode\":"+gameModeJson(p)+","+p.bag.fields()+"}";
    }
    private static double coordinate(String value, double bound, int precision) throws Fault {
        try {
            double n=Double.parseDouble(value);
            if (Double.isNaN(n) || Math.abs(n)>bound) throw new NumberFormatException();
            return Math.round(n*precision)/(double)precision;
        } catch (RuntimeException ex) { throw new Fault(400,"invalid","角色位置无效"); }
    }
    private static long counter(String s, long fallback) {
        try { return Long.parseLong(s); } catch (NumberFormatException ex) { return fallback; }
    }
    private static void comma(StringBuilder s, boolean first) { if (!first) s.append(','); }
    private String sync(Player p, Map<String,String> q, long now) throws Fault {
        if (p.lastPoll!=0 && now-p.lastPoll<45) throw new Fault(429,"limited","同步过于频繁");
        p.lastPoll=now;
        boolean changed=false;
        if (q.containsKey("x")) {
            double x=coordinate(q.get("x"),2048,100), y=coordinate(q.get("y"),512,100);
            double z=coordinate(q.get("z"),2048,100), yaw=coordinate(q.get("yaw"),1000000,1000);
            String movement=q.get("movement");
            if (!"run".equals(movement) && !"walk".equals(movement) && !"air".equals(movement)) movement="idle";
            changed=!p.placed || p.x!=x || p.y!=y || p.z!=z || p.yaw!=yaw || !p.movement.equals(movement);
            p.x=x; p.y=y; p.z=z; p.yaw=yaw; p.movement=movement; p.placed=true;
        }
        if (q.containsKey("nickname") && !p.name.equals(q.get("nickname"))) {
            String name=nickname(q.get("nickname"));
            changed |= !p.name.equals(name); p.name=name;
        }
        if (q.containsKey("color")) {
            String color=badge(q.get("color"));
            changed |= !p.color.equals(color); p.color=color;
        }
        if (changed && p.placed) { p.avatarJson=avatar(p); playersVersion++; }
        boolean sendPlayers=counter(q.get("sincePlayers"),-1)!=playersVersion;
        StringBuilder out=new StringBuilder(sendPlayers?256+sessions.size()*110:256);
        out.append("{\"ok\":true,\"playersVersion\":").append(playersVersion);
        boolean first=true;
        if (sendPlayers) {
            out.append(",\"players\":[");
            for (Player other : sessions.values()) {
                if (!other.placed) continue;
                comma(out,first); first=false;
                out.append(other.avatarJson);
            }
            out.append(']');
        }
        out.append(",\"messages\":["); first=true;
        long since=counter(q.get("since"),0);
        if (since<seq) {
            for (Message m : history) {
                if (m.seq<=since) continue;
                comma(out,first); first=false;
                out.append(m.json);
            }
        }
        out.append("],\"itemsVersion\":6,\"climateVersion\":1,\"liveWeatherVersion\":1,\"latest\":").append(seq).append(",\"now\":").append(System.currentTimeMillis())
            .append(",\"time\":").append(timeJson()).append(",\"climate\":").append(climateJson());
        out.append(",\"snowballsVersion\":2");
        out.append(",\"gameModesVersion\":1,\"gameMode\":").append(gameModeJson(p));
        if (counter(q.get("sinceSnowballs"),-1)!=snowballsRevision)
            out.append(",\"snowballs\":").append(snowballsJson());
        if (counter(q.get("sinceWorld"),-1)!=revision) {
            out.append(",\"world\":{\"revision\":").append(revision).append(",\"board\":").append(quote(board))
                .append(",\"doors\":{");
            first=true;
            for (String door:openDoors) { comma(out,first); first=false; out.append(quote(door)).append(":true"); }
            out.append('}');
            fireworks.append(out);
            out.append('}');
        }
        if (counter(q.get("sinceInventory"),-1)!=p.bag.version) out.append(',').append(p.bag.fields());
        else out.append(",\"inventoryVersion\":").append(p.bag.version);
        return out.append('}').toString();
    }
    private String itemAction(Player p,Map<String,String> q,long now,String kind) throws Fault {
        RoomFireworks.Bag bag=p.bag;
        long n=bag.actions.number(q.get("requestId"));
        String key;
        switch (kind) {
            case "equip": key="equip:"+q.get("item"); break;
            case "place": key="place:"+q.get("x")+"/"+q.get("y")+"/"+q.get("z"); break;
            case "ignite": key="ignite:"+q.get("id"); break;
            default: throw RoomFireworks.bad("未知道具互动");
        }
        String previous=bag.actions.replay(n,key);
        if (previous!=null) return previous;
        bag.credit=Math.min(6,bag.credit+(now-bag.lastAction)/150.0); bag.lastAction=now;
        if (bag.credit<1) throw new Fault(429,"limited","道具操作过快，请稍候再试");
        bag.credit--;
        String before=bag.held;
        if (kind.equals("equip")) bag.equip(RoomFireworks.item(q.get("item")));
        else {
            if (!p.placed) throw RoomFireworks.bad("角色位置尚未同步，请稍后再试");
            if (kind.equals("place")) {
                if (p.movement.equals("air")) throw RoomFireworks.bad("请先站稳再放烟花箱");
                fireworks.place(bag,p.id,p.x,p.y,p.z,q);
                revision++;
            } else if (fireworks.ignite(bag,p.x,p.y,p.z,q.get("id"),now)) revision++;
        }
        if (p.placed && !before.equals(bag.held)) { p.avatarJson=avatar(p); playersVersion++; }
        String result="{\"ok\":true,\"revision\":"+revision+","+bag.fields()+"}";
        return bag.actions.remember(n,key,result);
    }
    private String world(Player p, Map<String,String> q, long now) throws Fault {
        if ("spectator".equals(p.bag.gameMode)) throw new Fault(403,"denied","旁观模式不能操作校园物品");
        String kind=q.get("kind");
        if ("equip".equals(kind) || "place".equals(kind) || "ignite".equals(kind)) return itemAction(p,q,now,kind);
        if (p.lastWorld!=0 && now-p.lastWorld<100) throw new Fault(429,"limited","互动过于频繁");
        boolean changed;
        if ("door".equals(q.get("kind"))) {
            String id=q.get("id"), open=q.get("open");
            if (!CampusDoorIds.ALL.contains(id)) throw new Fault(400,"invalid","门编号无效");
            if ("true".equals(open) || "1".equals(open)) changed=openDoors.add(id);
            else if ("false".equals(open) || "0".equals(open)) changed=openDoors.remove(id);
            else throw new Fault(400,"invalid","门状态无效");
        } else if ("board".equals(q.get("kind"))) {
            String note=q.get("text");
            if (note==null || note.codePointCount(0,note.length())>32) throw new Fault(400,"invalid","板书最多 32 个字");
            note=clean(note,32); changed=!note.equals(board); board=note;
        } else throw new Fault(400,"invalid","未知校园互动");
        p.lastWorld=now;
        if (changed) revision++;
        return "{\"ok\":true,\"revision\":"+revision+"}";
    }
    private static String notice(String message) { return "{\"ok\":true,\"notice\":"+quote(message)+"}"; }
    private String say(Player p, Map<String,String> q, long now) throws Fault {
        String input=q.get("text");
        if (input==null || input.codePointCount(0,input.length())>160) throw new Fault(400,"invalid","消息最多 160 个字");
        String text=clean(input,160);
        if (text.isEmpty()) throw new Fault(400,"invalid","请输入消息");
        boolean give=text.regionMatches(true,0,"/give ",0,6);
        long requestId=0;
        if (give && p.admin && q.containsKey("requestId")) {
            requestId=p.bag.grants.number(q.get("requestId"));
            String previous=p.bag.grants.replay(requestId,text);
            if (previous!=null) return previous;
        }
        p.chatCredit=Math.min(5,p.chatCredit+(now-p.chatRefill)/750.0); p.chatRefill=now;
        if (p.chatCredit<1) throw new Fault(429,"limited","发送过快，稍后再试");
        p.chatCredit-=1;
        if (text.charAt(0)!='/') { push("chat",p,text); return "{\"ok\":true}"; }
        if (!p.admin) throw new Fault(403,"denied","只有房主可以使用指令");
        String[] parts=text.toLowerCase(Locale.ROOT).split("\\s+");
        if (parts.length==1 && parts[0].equals("/help"))
            return notice("/give @s|玩家编号 烟花棒|烟花箱|礼花 [数量] [小型|中型|大型|特大]　/give @s 混合礼花 [数量] [超长]　/give @s 窜天猴|飞天水母|地面陀螺|七彩转轮|彩珠筒|鞭炮 [数量]　/season auto|spring|summer|autumn|winter　/weather auto|clear|snow|live　/gamemode normal|infinite|spectator [@s|玩家编号]　/time real|day|night|cycle　/list　/kick 玩家编号　/help");
        if (parts[0].equals("/give")) {
            if (parts.length<3 || parts.length>5) throw RoomFireworks.bad("用法：/give @s 或玩家编号 烟花棒、烟花箱或礼花 [数量] [尺寸]");
            String who=parts[1];
            Player target=("@s".equals(who) || "@p".equals(who)) ? p : byId.get(who.startsWith("#") ? who.substring(1) : who);
            if (target==null) throw new Fault(404,"invalid","找不到该玩家，可输入 /list 查看编号");
            String item=RoomFireworks.item(parts[2]);
            int count=parts.length>=4 ? RoomFireworks.quantity(parts[3]) : 1;
            if (parts.length==5) item=RoomFireworks.withSize(item,parts[4]);
            boolean added=target.bag.grant(item,count);
            String what=RoomFireworks.name(item);
            String message=target.bag.infinite() ? target.name+" 已拥有无限物资，无需额外发放" : added ? "已给 "+target.name+"（#"+target.id+"）"+what+" × "+count
                    : target.name+" 已经拥有可持续闪烁的烟花棒";
            String result="{\"ok\":true,\"notice\":"+quote(message)+","+p.bag.fields()+"}";
            return requestId!=0 ? p.bag.grants.remember(requestId,text,result) : result;
        }
        if (parts.length==1 && parts[0].equals("/list")) {
            StringBuilder list=new StringBuilder();
            for (Player other : sessions.values()) {
                if (list.length()>0) list.append("、");
                list.append('#').append(other.id).append(' ').append(other.name);
                if (other.admin) list.append("（房主）");
            }
            return notice(list.toString());
        }
        if (parts.length==2 && parts[0].equals("/time") &&
                (parts[1].equals("real") || parts[1].equals("day") || parts[1].equals("night") || parts[1].equals("cycle"))) {
            mode=parts[1]; epoch=System.currentTimeMillis();
            push("system",null,"房主将校园时间设为"+(mode.equals("real")?"海林实时时间":mode.equals("day")?"白天":mode.equals("night")?"夜晚":"昼夜轮换"));
            return notice("房间时间已更新");
        }
        if (parts.length==2 && parts[0].equals("/season")) return climate(p,parts[1],null);
        if (parts.length==2 && parts[0].equals("/weather")) return climate(p,null,parts[1]);
        if ((parts.length==2 || parts.length==3) && parts[0].equals("/gamemode"))
            return gameMode(p,parts[1],parts.length==3?parts[2]:"@s");
        if (parts.length==2 && parts[0].equals("/kick")) {
            Player other=byId.get(parts[1].startsWith("#") ? parts[1].substring(1) : parts[1]);
            if (other==null) throw new Fault(404,"invalid","找不到该玩家，可输入 /list 查看编号");
            if (other.admin) throw new Fault(400,"invalid","房主不能移出自己");
            remove(other,"被房主移出房间");
            return notice("已移出玩家 #"+other.id);
        }
        throw new Fault(400,"invalid","指令无效，输入 /help 查看用法");
    }
    private long elapsed() { return 1+(System.nanoTime()-started)/1000000; }
    synchronized String request(String path, Map<String,String> q) throws Fault {
        if (closed) throw new Fault(401,"gone","房间已关闭");
        long now=elapsed();
        expire(now);
        if (path.equals("join")) return join(q,now);
        Player p=sessions.get(q.get("token"));
        if (p==null || now-p.lastSeen>=IDLE_MS) throw new Fault(401,"gone","已离开房间或连接过期");
        p.lastSeen=now;
        switch(path) {
            case "sync": return sync(p,q,now);
            case "world": return world(p,q,now);
            case "climate": return climate(p,q.get("season"),q.get("weather"));
            case "live-weather": return publishLiveWeather(p,q);
            case "snowball": return snowball(p,q,now);
            case "gamemode": return gameMode(p,q.get("mode"),q.get("target"));
            case "say": return say(p,q,now);
            case "leave": remove(p,"离开了房间"); return "{\"ok\":true}";
            default: throw new Fault(404,"invalid","房间接口不存在");
        }
    }
}
