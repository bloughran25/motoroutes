import btools.codec.DataBuffers;
import btools.codec.MicroCache;
import btools.codec.MicroCache2;
import btools.expressions.*;
import btools.mapaccess.*;
import java.io.*;
import java.util.*;

/**
 * Dumps every car-legal road in a bounding box from BRouter .rd5 files, with the cost our
 * routing profile gives it, as text for pack.py. Coordinates are BRouter ints: (deg+180)*1e6.
 * Highways we never ride are included (cost 1000) so the app can predict where Google Maps would go.
 *   N x y nodecost
 *   E ax ay bx by costForward costReverse kind kmh gx,gy;gx,gy...   (cost 0 = not allowed; kind: see kind())
 *   R x y positive fromx fromy tox toy                          (turn restriction at node x y)
 */
public class ExtractRoads {
  static double num(String tags, String key) {
    int i = tags.indexOf(key + "=");
    if (i < 0) return 0;
    int s = i + key.length() + 1, e = s;
    while (e < tags.length() && Character.isDigit(tags.charAt(e))) e++;
    return e > s ? Integer.parseInt(tags.substring(s, e)) : 0;
  }

  /** Bits 0-1: 0 other, 1 back road, 2 busy road, 3 highway we never ride. +8 limit over 40 mph, +16 multi-lane, +32 limit not recorded, +64 main highway. */
  static int kind(String tags) {
    double lanes = num(tags, " lanes");
    boolean arterial = tags.matches(".* highway=(primary|secondary).*");
    double limit = num(tags, " maxspeed"), town = num(tags, " estimated_town_class");
    // No lanes tag on a main road in town, or a fast one: assume more than one lane each way (as the profile does).
    boolean multi = lanes >= 3 || (tags.contains("oneway=yes") && lanes >= 2) || (arterial && lanes == 0 && (town > 1 || limit > 40 * KMH));
    // The data stores 35 and 40 mph as "60", 45 mph as "70". Untagged main highways are usually faster than 40.
    boolean fast = limit > 40 * KMH || (limit == 0 && tags.matches(".* highway=(primary|trunk|motorway).*"));
    int k = isHighway(tags) ? 3 : tags.contains(" highway=primary") || lanes >= 3 || multi && lanes > 0 ? 2
      : tags.matches(".* highway=(tertiary|unclassified|secondary).*") ? 1 : 0;
    // Rt 10, Rt 46, Rt 206 and the like, plus any fast multi-lane road.
    boolean major = isHighway(tags) || tags.contains(" highway=primary") || (multi && limit > 40 * KMH);
    return k | (major ? 64 : 0) | (fast ? 8 : 0) | (multi ? 16 : 0) | (limit == 0 ? 32 : 0);
  }

  static final double KMH = 1.609;

  static boolean isHighway(String tags) { return tags.matches(".* highway=(motorway|trunk).*"); }

  /** Realistic travel speed: a bit under the limit, or a guess from the road type when it isn't tagged. */
  static long kmh(String tags) {
    double max = num(tags, " maxspeed");
    if (max == 0) max = tags.contains(" highway=primary") ? 72 : tags.contains(" highway=secondary") ? 65
      : tags.contains(" highway=tertiary") ? 58 : tags.contains(" highway=unclassified") ? 52 : tags.contains(" highway=residential") ? 40 : 90;
    if (tags.matches(".* surface=(?!paved|asphalt|concrete).*")) max = Math.min(max, 35);
    return Math.round(Math.max(15, max * 0.88));
  }

  public static void main(String[] a) throws Exception {
    File segments = new File(a[0]), profile = new File(a[1]);
    double w = Double.parseDouble(a[2]), s = Double.parseDouble(a[3]), e = Double.parseDouble(a[4]), n = Double.parseDouble(a[5]);
    BExpressionMetaData meta = new BExpressionMetaData();
    BExpressionContextWay way = new BExpressionContextWay(meta);
    BExpressionContextNode node = new BExpressionContextNode(meta);
    node.setForeignContext(way);
    meta.readMetaData(new File(profile.getParentFile(), "lookups.dat"));
    way.parseFile(profile, "global");
    node.parseFile(profile, "global");

    DataBuffers buffers = new DataBuffers();
    OsmNodesMap unify = new OsmNodesMap();
    GeometryDecoder geo = new GeometryDecoder();
    PrintWriter out = new PrintWriter(new BufferedWriter(new FileWriter(a[6]), 1 << 20));
    Map<String, PhysicalFile> files = new HashMap<>();
    int div = 0;
    for (int lon = (int) Math.floor(w); lon < e; lon++) for (int lat = (int) Math.floor(s); lat < n; lat++) {
      int lo5 = Math.floorDiv(lon, 5) * 5, la5 = Math.floorDiv(lat, 5) * 5;
      String name = "W" + (-lo5) + "_N" + la5 + ".rd5";
      PhysicalFile pf = files.get(name);
      if (pf == null) files.put(name, pf = new PhysicalFile(new File(segments, name), buffers, meta.lookupVersion, meta.lookupMinorVersion));
      OsmFile f = new OsmFile(pf, lon + 180, lat + 90, buffers);
      if (!f.hasData()) continue;
      div = pf.divisor;
      int cell = 1000000 / div;
      for (int cx = 0; cx < div; cx++) for (int cy = 0; cy < div; cy++) {
        int x0 = (lon + 180) * 1000000 + cx * cell + cell / 2, y0 = (lat + 90) * 1000000 + cy * cell + cell / 2;
        double dx = x0 / 1e6 - 180, dy = y0 / 1e6 - 90;
        if (dx < w || dx > e || dy < s || dy > n) continue;
        MicroCache mc = f.createMicroCache(x0, y0, buffers, null, null, null);
        for (int i = 0; i < mc.getSize(); i++) {
          long id = mc.getIdForIndex(i);
          if (!mc.getAndClear(id)) continue;
          read((MicroCache2) mc, new OsmNode(id), unify, way, node, geo, out);
        }
      }
      System.err.println("done " + lon + " " + lat);
    }
    out.close();
  }

  // Same layout as OsmNode.parseNodeBody2, but writes the data out instead of building a graph.
  static void read(MicroCache2 mc, OsmNode me, OsmNodesMap unify, BExpressionContextWay way, BExpressionContextNode node,
                   GeometryDecoder geo, PrintWriter out) {
    while (mc.readBoolean()) {
      int exceptions = mc.readShort();
      boolean positive = mc.readBoolean();
      int fx = mc.readInt(), fy = mc.readInt(), tx = mc.readInt(), ty = mc.readInt();
      if ((exceptions & 2) == 0) out.println("R " + me.ilon + " " + me.ilat + " " + (positive ? 1 : 0) + " " + fx + " " + fy + " " + tx + " " + ty);
    }
    me.selev = mc.readShort();
    int size = mc.readVarLengthUnsigned();
    if (size > 0) {
      node.evaluate(false, mc.readUnified(size, unify.getByteArrayUnifier()));
      int cost = (int) node.getInitialcost();
      if (cost > 0) out.println("N " + me.ilon + " " + me.ilat + " " + cost);
    }
    while (mc.hasMoreData()) {
      int end = mc.getEndPointer();
      int x = me.ilon + mc.readVarLengthSigned(), y = me.ilat + mc.readVarLengthSigned();
      int code = mc.readVarLengthUnsigned();
      byte[] desc = (code >> 1) > 0 ? mc.readUnified(code >> 1, way) : null;
      byte[] geometry = mc.readDataUntil(end);
      if ((code & 1) != 0 || desc == null || (x == me.ilon && y == me.ilat)) continue; // reverse copy or self-loop
      String tags = " " + way.getKeyValueDescription(false, desc);
      if (tags.contains(" highway=service")) continue; // driveways and parking lots
      way.evaluate(false, desc);
      float cf = way.getCostfactor();
      way.evaluate(true, desc);
      float cr = way.getCostfactor();
      if (cf >= 9999) cf = 0;
      if (cr >= 9999) cr = 0;
      if (cf == 0 && cr == 0) {
        if (!isHighway(tags) || tags.matches(".* (access|motor_vehicle|motorcar)=(no|private).*")) continue;
        boolean oneway = tags.contains(" oneway=yes") || (tags.contains(" highway=motorway") && !tags.contains(" oneway="));
        cf = tags.contains(" oneway=-1") ? 0 : 1000;
        cr = oneway ? 0 : 1000;
      }
      StringBuilder g = new StringBuilder();
      if (geometry != null) {
        OsmNode to = new OsmNode(x, y);
        for (OsmTransferNode t = geo.decodeGeometry(geometry, me, to, false); t != null; t = t.next)
          g.append(g.length() > 0 ? ";" : "").append(t.ilon).append(',').append(t.ilat);
      }
      out.println("E " + me.ilon + " " + me.ilat + " " + x + " " + y + " " + cf + " " + cr + " " + kind(tags) + " " + kmh(tags) + " " + (g.length() == 0 ? "-" : g));
    }
  }
}
