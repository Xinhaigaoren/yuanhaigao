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
    static final String MEDLEY = "aerial_medley_long";
    static final int MEDLEY_MS = 180000;
    static final String[] NOVELTY_ITEMS = {"newyear_rocket", "newyear_jellyfish", "newyear_spinner", "newyear_wheel", "newyear_candle", "newyear_crackers"};
    static final String[] NOVELTY_SHAPES = {"rocket", "jellyfish", "groundspinner", "wheel", "candle", "crackers"};
    static final String[] NOVELTY_NAMES = {"窜天猴", "飞天水母", "地面陀螺", "七彩转轮", "彩珠筒", "鞭炮"};
    static final int[] NOVELTY_MS = {4500, 8000, 8500, 12000, 14000, 8000};
    static final String[] SHAPES = {"sphere", "heart", "star", "year2027", "crest", "blessing", "pistil", "brocade", "strobe", "fish"};
    static final String[] SHAPE_NAMES = {"球形礼花", "爱心礼花", "星形礼花", "2027礼花", "校徽礼花", "祝福礼花", "双层礼花", "锦冠礼花", "闪星礼花", "游星礼花"};
    static final String[] SIZES = {"small", "medium", "large", "grand"};
    static final String[] SIZE_NAMES = {"小型", "中型", "大型", "特大"};
    static final int[] DURATION_MS = {10000, 18000, 30000, 45000};
    static final int REGULAR_ITEMS = SHAPES.length * SIZES.length;
    static final String[] AERIAL_ITEMS = new String[REGULAR_ITEMS + 1 + NOVELTY_ITEMS.length];
    static {
        for (int shape = 0; shape < SHAPES.length; shape++) {
            for (int size = 0; size < SIZES.length; size++) {
                AERIAL_ITEMS[shape * 4 + size] = "aerial_" + SHAPES[shape]
                        + (size == 1 ? "" : "_" + SIZES[size]);
            }
        }
        AERIAL_ITEMS[REGULAR_ITEMS] = MEDLEY;
        System.arraycopy(NOVELTY_ITEMS,0,AERIAL_ITEMS,REGULAR_ITEMS+1,NOVELTY_ITEMS.length);
    }

    static final class Bag {
        boolean sparkler;
        int boxes;
        final int[] aerial = new int[AERIAL_ITEMS.length];
        String held=NONE;
        String gameMode="normal", normalHeld=NONE;
        long version;
        long lastAction;
        double credit=6;
        final Receipt actions=new Receipt(), grants=new Receipt();
        String fields() {
            StringBuilder out = new StringBuilder("\"inventoryVersion\":").append(version)
                    .append(",\"inventory\":{\"sparkler\":").append(sparkler)
                    .append(",\"firework_box\":").append(boxes)
                    .append(",\"mode\":").append(RoomState.quote(gameMode)).append(",\"infinite\":").append(infinite());
            for (int i = 0; i < aerial.length; i++) {
                out.append(',').append(RoomState.quote(AERIAL_ITEMS[i])).append(':').append(aerial[i]);
            }
            return out.append(",\"held\":").append(RoomState.quote(held)).append('}').toString();
        }
        int count(String item) {
            if (infinite() && isBox(item)) return MAX_BOXES;
            if (BOX.equals(item)) return boxes;
            int index = aerialIndex(item);
            return index < 0 ? 0 : aerial[index];
        }
        int totalBoxes() {
            int total = boxes;
            for (int amount : aerial) total += amount;
            return total;
        }
        boolean grant(String item,int count) throws RoomState.Fault {
            if (STICK.equals(item)) {
                if (count!=1) throw bad("烟花棒可一直使用，每人一根");
                if (infinite() || sparkler) return false;
                sparkler=true;
            } else if (isBox(item)) {
                if (infinite() && count>=1 && count<=MAX_BOXES) return false;
                if (count<1 || count>MAX_BOXES || totalBoxes()+count>MAX_BOXES)
                    throw bad("每人最多携带 64 个烟花箱和礼花箱");
                if (BOX.equals(item)) boxes+=count;
                else aerial[aerialIndex(item)]+=count;
            } else throw bad("未知物品，可选烟花棒、烟花箱、礼花或年节小烟火：窜天猴、水母、陀螺、转轮、彩珠筒、鞭炮");
            version++; return true;
        }
        void equip(String item) throws RoomState.Fault {
            if ("spectator".equals(gameMode)) throw new RoomState.Fault(403,"denied","旁观模式不能使用物品");
            if (STICK.equals(item) && !sparkler && !infinite() || isBox(item) && count(item)==0) throw bad("尚未获得这件物品");
            if (!NONE.equals(item) && !STICK.equals(item) && !isBox(item)) throw bad("无法装备这件物品");
            if (held.equals(item)) return;
            held=item; version++;
        }
        void consumeBox() {
            if (infinite()) return;
            if (BOX.equals(held)) boxes--;
            else aerial[aerialIndex(held)]--;
            if (count(held)==0) held=NONE;
            version++;
        }
        boolean infinite() { return "infinite".equals(gameMode); }
        boolean setGameMode(String value) {
            if (gameMode.equals(value)) return false;
            if ("normal".equals(gameMode)) normalHeld=held;
            gameMode=value;
            if ("spectator".equals(value)) held=NONE;
            else if ("normal".equals(value)) {
                held=STICK.equals(normalHeld) && sparkler || isBox(normalHeld) && count(normalHeld)>0 ? normalHeld : NONE;
            }
            version++;return true;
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
        final String id,owner,shape,size;
        final double x,y,z;
        final int duration;
        long litAt, expires;
        Prop(String id,String owner,double x,double y,double z,String item) {
            this.id=id; this.owner=owner; this.x=x; this.y=y; this.z=z;
            int index = aerialIndex(item);
            boolean mixed = MEDLEY.equals(item);
            int novelty = noveltyIndex(item);
            shape = novelty >= 0 ? NOVELTY_SHAPES[novelty] : mixed ? "medley" : index < 0 ? "fountain" : SHAPES[index / 4];
            size = novelty >= 0 ? "standard" : mixed ? "long" : index < 0 ? "medium" : SIZES[index % 4];
            duration = novelty >= 0 ? NOVELTY_MS[novelty] : mixed ? MEDLEY_MS : index < 0 ? FOUNTAIN_MS : DURATION_MS[index % 4];
        }
    }
    private final Map<String,Prop> placed=new LinkedHashMap<>();
    private long nextId=1;
    static RoomState.Fault bad(String why) { return new RoomState.Fault(400,"invalid",why); }
    static int aerialIndex(String item) {
        for (int i = 0; i < AERIAL_ITEMS.length; i++) {
            if (AERIAL_ITEMS[i].equals(item)) return i;
        }
        return -1;
    }
    static boolean isBox(String item) {
        return BOX.equals(item) || aerialIndex(item) >= 0;
    }
    static int noveltyIndex(String item) {
        for (int i = 0; i < NOVELTY_ITEMS.length; i++) if (NOVELTY_ITEMS[i].equals(item)) return i;
        return -1;
    }
    static String item(String word) {
        if ("烟花棒".equals(word)) return STICK;
        if ("烟花箱".equals(word)) return BOX;
        if ("空手".equals(word)) return NONE;
        for (int i = 0; i < NOVELTY_NAMES.length; i++) if (NOVELTY_NAMES[i].equals(word)) return NOVELTY_ITEMS[i];
        if ("冲天猴".equals(word)) return NOVELTY_ITEMS[0];
        if ("水母".equals(word) || "旋转飞天水母".equals(word)) return NOVELTY_ITEMS[1];
        if ("地面开花".equals(word) || "小陀螺".equals(word)) return NOVELTY_ITEMS[2];
        if ("风火轮".equals(word) || "转轮".equals(word)) return NOVELTY_ITEMS[3];
        if ("罗马烛光".equals(word)) return NOVELTY_ITEMS[4];
        if ("大地红".equals(word)) return NOVELTY_ITEMS[5];
        if ("礼花".equals(word) || "升空烟花".equals(word)) return "aerial_sphere";
        if ("2027".equals(word) || "2027烟花".equals(word)) return "aerial_year2027";
        if ("海高校徽".equals(word) || "校徽烟花".equals(word)) return "aerial_crest";
        if ("前程似锦".equals(word) || "祝福烟花".equals(word)) return "aerial_blessing";
        if ("花心礼花".equals(word) || "双色双层".equals(word) || "双色双层礼花".equals(word) ||
                "双层烟花".equals(word)) return "aerial_pistil";
        if ("金丝礼花".equals(word) || "锦冠烟花".equals(word)) return "aerial_brocade";
        if ("闪星烟花".equals(word)) return "aerial_strobe";
        if ("游鱼礼花".equals(word) || "游星烟花".equals(word)) return "aerial_fish";
        if ("混合礼花".equals(word) || "超长礼花".equals(word) || "混合烟花".equals(word) ||
                "超长混合礼花".equals(word) || "medley".equals(word)) return MEDLEY;
        for (int i = 0; i < SHAPE_NAMES.length; i++) {
            if (SHAPE_NAMES[i].equals(word)) return AERIAL_ITEMS[i * 4 + 1];
        }
        return word;
    }
    static String withSize(String item,String size) throws RoomState.Fault {
        if (noveltyIndex(item) >= 0) {
            if ("standard".equals(size) || "标准".equals(size) || "标准型".equals(size)) return item;
            throw bad("年节小烟火使用固定标准规格，不分小、中、大、特大");
        }
        if (MEDLEY.equals(item)) {
            if ("long".equals(size) || "超长".equals(size) || "超长型".equals(size)) return MEDLEY;
            throw bad("混合礼花固定为超长型，约 3 分钟");
        }
        int index = aerialIndex(item);
        if (index < 0) throw bad("尺寸只适用于升空礼花");
        int selected;
        switch (size) {
            case "small": case "小": case "小型": selected = 0; break;
            case "medium": case "中": case "中型": selected = 1; break;
            case "large": case "大": case "大型": selected = 2; break;
            case "grand": case "特大": case "特大型": selected = 3; break;
            default: throw bad("礼花尺寸可选小型、中型、大型或特大");
        }
        return AERIAL_ITEMS[(index / 4) * 4 + selected];
    }
    static String name(String item) {
        if (STICK.equals(item)) return "烟花棒";
        if (BOX.equals(item)) return "烟花箱";
        if (MEDLEY.equals(item)) return "混合礼花（超长型）";
        int novelty = noveltyIndex(item);
        if (novelty >= 0) return NOVELTY_NAMES[novelty];
        int index = aerialIndex(item);
        return index < 0 ? item : SHAPE_NAMES[index / 4] + "（" + SIZE_NAMES[index % 4] + "）";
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
        if (!isBox(bag.held) || bag.count(bag.held)==0) throw bad("先拿起已获得的烟花箱或礼花箱");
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
        placed.put(id,new Prop(id,owner,x,y,z,bag.held));
        bag.consumeBox();
    }
    boolean ignite(Bag bag,double px,double py,double pz,String id,long now) throws RoomState.Fault {
        if (!STICK.equals(bag.held) || !bag.sparkler && !bag.infinite()) throw bad("先拿起烟花棒，再靠近烟花箱");
        Prop prop=placed.get(id);
        if (prop==null) throw bad("这个烟花箱已经不在场上");
        if (distance2(px,pz,prop.x,prop.z)>2.5*2.5 || Math.abs(py-prop.y)>1 ||
                !FireworkGround.canReach(px,py+.53,pz,prop.x,prop.y+.28,prop.z))
            throw bad("再靠近烟花箱一点");
        if (prop.litAt!=0) return false;
        prop.litAt=System.currentTimeMillis();
        prop.expires=now+prop.duration;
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
                .append(",\"shape\":").append(RoomState.quote(p.shape))
                .append(",\"size\":").append(RoomState.quote(p.size))
                .append(",\"litAt\":").append(p.litAt).append('}');
            first=false;
        }
        out.append(']');
    }
}
