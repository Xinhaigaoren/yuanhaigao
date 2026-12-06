package cn.yuanhaigao.campus;

import java.io.*;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.zip.CRC32;

/** Two small snapshots. A power loss during a write leaves the previous slot readable. */
final class RoomSnowStore {
    static final int LIMIT = 50;
    private static final int MAGIC = 0x59485331;
    private final File base;
    private long generation;

    RoomSnowStore(File base) { this.base = base; }
    private File slot(long n) { return new File(base.getPath() + ((n & 1) == 0 ? ".a" : ".b")); }

    void load(Map<String,RoomState.Snowball> result) {
        for (int i=0; i<2; i++) {
            File file=slot(i);
            if (!file.isFile() || file.length()>4096) continue;
            try (DataInputStream in=new DataInputStream(new BufferedInputStream(new FileInputStream(file)))) {
                int length=in.readInt();
                if (length<16 || length>4096 || length+8!=file.length()) continue;
                byte[] bytes=new byte[length]; in.readFully(bytes);
                CRC32 crc=new CRC32(); crc.update(bytes);
                if ((int)crc.getValue()!=in.readInt()) continue;
                DataInputStream data=new DataInputStream(new ByteArrayInputStream(bytes));
                if (data.readInt()!=MAGIC) continue;
                long seq=data.readLong(); int count=data.readInt();
                if (seq<=generation || count<0 || count>LIMIT || length!=16+48*count) continue;
                Map<String,RoomState.Snowball> balls=new LinkedHashMap<>();
                for (int j=0; j<count; j++) {
                    long id=data.readLong(), owner=data.readLong();
                    RoomState.Snowball b=new RoomState.Snowball();
                    b.id="snow-"+id; b.owner=Long.toString(owner);
                    b.x=data.readDouble(); b.y=data.readDouble(); b.z=data.readDouble(); b.radius=data.readDouble();
                    if (id<1 || id>999999999999L || owner<1 || owner>999999999999L ||
                        !(Math.abs(b.x)<=2048 && Math.abs(b.y)<=512 && Math.abs(b.z)<=2048 && b.radius>=.18 && b.radius<=.85) ||
                        balls.put(b.id,b)!=null) throw new IOException("invalid snowball");
                }
                generation=seq; result.clear(); result.putAll(balls);
            } catch (IOException ignored) { /* Another slot can survive an interrupted write. */ }
        }
    }

    void save(Collection<RoomState.Snowball> balls) throws IOException {
        long next=generation+1;
        ByteArrayOutputStream buffer=new ByteArrayOutputStream(16+48*balls.size());
        DataOutputStream data=new DataOutputStream(buffer);
        data.writeInt(MAGIC); data.writeLong(next); data.writeInt(balls.size());
        for (RoomState.Snowball b:balls) {
            data.writeLong(Long.parseLong(b.id.substring(5))); data.writeLong(Long.parseLong(b.owner));
            data.writeDouble(b.x); data.writeDouble(b.y); data.writeDouble(b.z); data.writeDouble(b.radius);
        }
        byte[] bytes=buffer.toByteArray(); CRC32 crc=new CRC32(); crc.update(bytes);
        try (FileOutputStream file=new FileOutputStream(slot(next));
             DataOutputStream out=new DataOutputStream(new BufferedOutputStream(file))) {
            out.writeInt(bytes.length); out.write(bytes); out.writeInt((int)crc.getValue());
            out.flush(); file.getFD().sync();
        }
        generation=next;
    }
}
