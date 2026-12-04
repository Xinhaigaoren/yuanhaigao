package cn.yuanhaigao.campus;

import java.io.ByteArrayInputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.util.zip.InflaterInputStream;

/** Tests a proposed prop against the same walkable surfaces and obstacles as the game. */
final class FireworkGround {
    private static final FireworkGround CAMPUS = load();
    private static final double BOX_RADIUS = .28;
    private final double minX, maxX, minZ, maxZ;
    private final Polygon[] indoors;
    private final Surface[] ground;
    private final Obstacle[] obstacles;

    private static final class Polygon {
        final float[] xs, zs;
        double left=Double.POSITIVE_INFINITY, right=Double.NEGATIVE_INFINITY;
        double near=Double.POSITIVE_INFINITY, far=Double.NEGATIVE_INFINITY;
        Polygon(DataInputStream data) throws IOException {
            int n=data.readUnsignedShort(); xs=new float[n]; zs=new float[n];
            for (int i=0;i<n;i++) {
                xs[i]=data.readFloat(); zs[i]=data.readFloat();
                left=Math.min(left,xs[i]); right=Math.max(right,xs[i]);
                near=Math.min(near,zs[i]); far=Math.max(far,zs[i]);
            }
        }
        boolean touches(double x,double z,double radius) {
            if (x<left-radius || x>right+radius || z<near-radius || z>far+radius) return false;
            boolean inside=false;
            for (int i=0,j=xs.length-1;i<xs.length;j=i++) {
                double ax=xs[j], az=zs[j], bx=xs[i], bz=zs[i];
                double dx=bx-ax, dz=bz-az;
                if ((az>z)!=(bz>z) && x<ax+(z-az)*dx/dz) inside=!inside;
                if (radius>0) {
                    double len=dx*dx+dz*dz;
                    double t=len==0 ? 0 : Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/len));
                    double px=x-ax-t*dx, pz=z-az-t*dz;
                    if (px*px+pz*pz<=radius*radius) return true;
                }
            }
            return inside;
        }
    }
    private static final class Surface {
        final Polygon polygon;
        final double x,z,dx,dz,length2,y,rise;
        Surface(DataInputStream in) throws IOException {
            polygon=new Polygon(in);
            if (in.readUnsignedByte()==0) {
                y=in.readFloat(); x=z=dx=dz=rise=length2=0;
            } else {
                x=in.readFloat(); z=in.readFloat(); dx=in.readFloat()-x; dz=in.readFloat()-z;
                y=in.readFloat(); rise=in.readFloat()-y; length2=dx*dx+dz*dz;
            }
        }
        double height(double px,double pz) {
            if (length2==0) return y;
            return y+rise*Math.max(0,Math.min(1,((px-x)*dx+(pz-z)*dz)/length2));
        }
    }
    private static final class Obstacle {
        final Polygon polygon;
        final double low,high;
        Obstacle(DataInputStream in) throws IOException {
            polygon=new Polygon(in); low=in.readFloat(); high=in.readFloat();
        }
    }
    private FireworkGround(DataInputStream in) throws IOException {
        minX=in.readFloat(); maxX=in.readFloat(); minZ=in.readFloat(); maxZ=in.readFloat();
        indoors=new Polygon[in.readUnsignedShort()];
        for (int i=0;i<indoors.length;i++) indoors[i]=new Polygon(in);
        ground=new Surface[in.readUnsignedShort()];
        for (int i=0;i<ground.length;i++) ground[i]=new Surface(in);
        obstacles=new Obstacle[in.readUnsignedShort()];
        for (int i=0;i<obstacles.length;i++) obstacles[i]=new Obstacle(in);
    }
    private static FireworkGround load() {
        String[] parts=CampusGroundData.DEFLATED_HEX;
        int size=0;
        for (String part:parts) size+=part.length()/2;
        byte[] compressed=new byte[size]; int offset=0;
        for (String part:parts) {
            for (int i=0;i<part.length();i+=2)
                compressed[offset++]=(byte)((Character.digit(part.charAt(i),16)<<4) | Character.digit(part.charAt(i+1),16));
        }
        try (DataInputStream in=new DataInputStream(new InflaterInputStream(new ByteArrayInputStream(compressed)))) {
            return new FireworkGround(in);
        } catch (IOException invalid) { throw new ExceptionInInitializerError(invalid); }
    }
    static boolean canPlace(double x,double y,double z) {
        return CAMPUS.clear(x,y,z);
    }
    private Surface highest(double x,double z) {
        Surface best=null;
        double height=Double.NEGATIVE_INFINITY;
        for (Surface s:ground) {
            if (!s.polygon.touches(x,z,0)) continue;
            double next=s.height(x,z);
            if (next>=height-.00001) { height=next; best=s; }
        }
        return best;
    }
    private boolean clear(double x,double y,double z) {
        if (x<minX+.32 || x>maxX-.32 || z<minZ+.32 || z>maxZ-.32) return false;
        for (Polygon b:indoors) if (b.touches(x,z,0)) return false;
        Surface center=highest(x,z);
        if (center==null || center.length2!=0 || Math.abs(center.y-y)>.075) return false;
        for (int sx=-1;sx<=1;sx+=2) {
            for (int sz=-1;sz<=1;sz+=2) {
                double cx=x+sx*BOX_RADIUS, cz=z+sz*BOX_RADIUS;
                Surface corner=highest(cx,cz);
                if (corner==null || Math.abs(corner.height(cx,cz)-center.y)>.09) return false;
            }
        }
        for (Obstacle o:obstacles) {
            if (o.high>y+.035 && o.low<y+.46 && o.polygon.touches(x,z,BOX_RADIUS)) return false;
        }
        return true;
    }
    static boolean canReach(double x,double y,double z,double tx,double ty,double tz) {
        // Find intersections of the hand-to-prop segment with campus walls/fences,
        // evaluating the actual hand height at each crossing.
        double dx=tx-x, dz=tz-z;
        for (Obstacle o:CAMPUS.obstacles) {
            Polygon p=o.polygon;
            if (Math.max(y,ty)<o.low || Math.min(y,ty)>o.high ||
                Math.max(x,tx)<p.left || Math.min(x,tx)>p.right ||
                Math.max(z,tz)<p.near || Math.min(z,tz)>p.far) continue;
            if (y>o.low && y<o.high && p.touches(x,z,0)) return false;
            for (int i=0,j=p.xs.length-1;i<p.xs.length;j=i++) {
                double ex=p.xs[i]-p.xs[j], ez=p.zs[i]-p.zs[j];
                double det=dx*ez-dz*ex;
                if (Math.abs(det)<.0000001) continue;
                double ox=p.xs[j]-x, oz=p.zs[j]-z;
                double t=(ox*ez-oz*ex)/det, u=(ox*dz-oz*dx)/det;
                if (t<0 || t>1 || u<0 || u>1) continue;
                double at=y+(ty-y)*t;
                if (at>o.low && at<o.high) return false;
            }
        }
        return true;
    }
}
