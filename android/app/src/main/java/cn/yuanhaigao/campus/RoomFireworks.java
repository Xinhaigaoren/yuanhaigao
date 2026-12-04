package cn.yuanhaigao.campus;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

/** Virtual props owned by one room. All operations execute under RoomState's single authority lock. */
final class RoomFireworks {
    static final int MAX_BOXES = 64;
    static final int MAX_PLACED = 32;
    static final int FOUNTAIN_MS = 6000;
    static final String NONE = "none", STICK = "sparkler", BOX = "firework_box";

    static final class Bag {
        boolean sparkler;
        int boxes;
        String held=NONE;
        long version;
        long lastAction;
        double credit=6;
        final Receipt actions=new Receipt(), grants=new Receipt();
        String fields() {
            return "\"inventoryVersion\":"+version+",\"inventory\":{\"sparkler\":"+sparkler+
                    ",\"firework_box\":"+boxes+",\"held\":"+RoomState.quote(held)+"}";
        }
        boolean grant(String item,int count) throws RoomState.Fault {
            if (STICK.equals(item)) {
                if (count!=1) throw bad("烟花棒可一直使用，每人一根");
                if (sparkler) return false;
                sparkler=true;
            } else if (BOX.equals(item)) {
                if (count<1 || count>MAX_BOXES || boxes+count>MAX_BOXES)
                    throw bad("每人最多携带 64 个烟花箱");
                boxes+=count;
            } else throw bad("未知物品，可选烟花棒或烟花箱");
            version++; return true;
        }
        void equip(String item) throws RoomState.Fault {
            if (STICK.equals(item) && !sparkler || BOX.equals(item) && boxes==0) throw bad("尚未获得这件物品");
            if (!NONE.equals(item) && !STICK.equals(item) && !BOX.equals(item)) throw bad("无法装备这件物品");
            if (held.equals(item)) return;
            held=item; version++;
        }
        void consumeBox() {
            boxes--;
            if (boxes==0) held=NONE;
            version++;
        }
    }

    /** A monotonically increasing number per ordered client stream avoids spending twice on an HTTP retry. */
    static final class Receipt {
        long last;
        String request, reply;
        long number(String raw) throws RoomState.Fault {
            try {
                long n=Long.parseLong(raw);
                if (n<=0 || n>9007199254740991L) throw new NumberFormatException();
                return n;
            } catch (NumberFormatException ex) { throw bad("操作编号无效"); }
        }
        String replay(long n,String key) throws RoomState.Fault {
            if (n>last) return null;
            if (n==last && key.equals(request)) return reply;
            throw new RoomState.Fault(409,"stale","该操作已经处理，请刷新物品状态");
        }
        String remember(long n,String key,String response) {
            last=n; request=key; reply=response; return response;
        }
    }

    private static final class Prop {
        final String id,owner;
        final double x,y,z;
        long litAt, expires;
        Prop(String id,String owner,double x,double y,double z) {
            this.id=id; this.owner=owner; this.x=x; this.y=y; this.z=z;
        }
    }
    private final Map<String,Prop> placed=new LinkedHashMap<>();
    private long nextId=1;
    static RoomState.Fault bad(String why) { return new RoomState.Fault(400,"invalid",why); }
    static String item(String word) {
        if ("烟花棒".equals(word)) return STICK;
        if ("烟花箱".equals(word)) return BOX;
        if ("空手".equals(word)) return NONE;
        return word;
    }
    static int quantity(String raw) throws RoomState.Fault {
        try {
            int n=Integer.parseInt(raw);
            if (n<=0 || n>MAX_BOXES) throw new NumberFormatException();
            return n;
        } catch (NumberFormatException ex) { throw bad("数量应为 1 到 64 的整数"); }
    }
    private static double metres(String raw) throws RoomState.Fault {
        try {
            double value=Double.parseDouble(raw);
            if (Double.isNaN(value) || Math.abs(value)>4096) throw new NumberFormatException();
            return Math.round(value*1000)/1000d;
        } catch (RuntimeException invalid) { throw bad("烟花箱位置无效"); }
    }
    private static double distance2(double ax,double az,double bx,double bz) {
        double dx=ax-bx,dz=az-bz;
        return dx*dx+dz*dz;
    }
    void place(Bag bag,String owner,double px,double py,double pz,Map<String,String> q) throws RoomState.Fault {
        if (!BOX.equals(bag.held) || bag.boxes==0) throw bad("先拿起已获得的烟花箱");
        if (placed.size()>=MAX_PLACED) throw bad("场上的烟花箱已满，请先燃放现有的箱子");
        double x=metres(q.get("x")),y=metres(q.get("y")),z=metres(q.get("z"));
        if (distance2(px,pz,x,z)>2.75*2.75 || Math.abs(py-y)>.65 || !FireworkGround.canPlace(x,y,z) ||
                !FireworkGround.canReach(px,py+.53,pz,x,y+.28,z))
            throw bad("请在身边空旷的室外地面放置");
        for (Prop prop:placed.values()) {
            if (Math.abs(y-prop.y)<.6 && distance2(x,z,prop.x,prop.z)<.72*.72)
                throw bad("这里已经放了一个烟花箱");
        }
        String id="fw"+nextId++;
        placed.put(id,new Prop(id,owner,x,y,z));
        bag.consumeBox();
    }
    boolean ignite(Bag bag,double px,double py,double pz,String id,long now) throws RoomState.Fault {
        if (!STICK.equals(bag.held) || !bag.sparkler) throw bad("先拿起烟花棒，再靠近烟花箱");
        Prop prop=placed.get(id);
        if (prop==null) throw bad("这个烟花箱已经不在场上");
        if (distance2(px,pz,prop.x,prop.z)>2.5*2.5 || Math.abs(py-prop.y)>1 ||
                !FireworkGround.canReach(px,py+.53,pz,prop.x,prop.y+.28,prop.z))
            throw bad("再靠近烟花箱一点");
        if (prop.litAt!=0) return false;
        prop.litAt=System.currentTimeMillis();
        prop.expires=now+FOUNTAIN_MS;
        return true;
    }
    boolean clear(String leaving,long now) {
        boolean changed=false;
        for (Iterator<Prop> it=placed.values().iterator();it.hasNext();) {
            Prop p=it.next();
            if (p.litAt!=0 ? now>=p.expires : p.owner.equals(leaving)) {
                it.remove(); changed=true;
            }
        }
        return changed;
    }
    void append(StringBuilder out) {
        out.append(",\"boxes\":[");
        boolean first=true;
        for (Prop p:placed.values()) {
            if (!first) out.append(',');
            out.append("{\"id\":").append(RoomState.quote(p.id)).append(",\"x\":").append(p.x)
                .append(",\"y\":").append(p.y).append(",\"z\":").append(p.z)
                .append(",\"litAt\":").append(p.litAt).append('}');
            first=false;
        }
        out.append(']');
    }
}
