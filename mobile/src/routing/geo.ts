import { LatLng } from '../types';

const R = 6371000;
const toR = Math.PI / 180;

export function haversine(a: LatLng, b: LatLng) {
  const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Point at distance (m) and bearing (deg) from origin. */
export function destination(o: LatLng, distM: number, bearingDeg: number): LatLng {
  const d = distM / R, b = bearingDeg * toR, la = o.lat * toR, lo = o.lng * toR;
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return { lat: la2 / toR, lng: lo2 / toR };
}

export function bearing(a: LatLng, b: LatLng) {
  const y = Math.sin((b.lng - a.lng) * toR) * Math.cos(b.lat * toR);
  const x = Math.cos(a.lat * toR) * Math.sin(b.lat * toR) - Math.sin(a.lat * toR) * Math.cos(b.lat * toR) * Math.cos((b.lng - a.lng) * toR);
  return (Math.atan2(y, x) / toR + 360) % 360;
}

/** Resample polyline at a fixed spacing (m). */
export function resample(coords: LatLng[], stepM: number): LatLng[] {
  if (coords.length < 2) return coords;
  const out: LatLng[] = [coords[0]];
  let carry = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i];
    const seg = haversine(a, b);
    let t = stepM - carry;
    while (t <= seg) {
      const f = t / seg;
      out.push({ lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f });
      t += stepM;
    }
    carry = seg - (t - stepM);
  }
  return out;
}

/** ~50 m grid cell key, used for overlap/similarity checks. */
export const cellKey = (p: LatLng) => `${Math.round(p.lat * 2000)},${Math.round(p.lng * 1500)}`;

/** Sum of gentle heading changes per mile (curves, not intersection turns). */
export function curviness(coords: LatLng[]): number {
  const pts = resample(coords, 40);
  if (pts.length < 3) return 0;
  let total = 0;
  for (let i = 2; i < pts.length; i++) {
    let d = Math.abs(bearing(pts[i - 1], pts[i]) - bearing(pts[i - 2], pts[i - 1]));
    if (d > 180) d = 360 - d;
    if (d < 60) total += d; // >60° in 40 m is an intersection turn, not a curve
  }
  const miles = (pts.length * 40) / 1609.34;
  return total / miles;
}

/** Fraction of the route that re-traces ground already covered (out-and-back spurs). */
export function overlap(coords: LatLng[]): number {
  const pts = resample(coords, 25);
  const firstSeen = new Map<string, number>();
  let repeats = 0;
  pts.forEach((p, i) => {
    const k = cellKey(p);
    const s = firstSeen.get(k);
    if (s === undefined) firstSeen.set(k, i);
    else if (i - s > 12) repeats++; // revisiting the same cell much later
  });
  return pts.length ? repeats / pts.length : 0;
}

export function cellSet(coords: LatLng[]): Set<string> {
  return new Set(resample(coords, 25).map(cellKey));
}

export function jaccard(a: Set<string>, b: Set<string>) {
  let inter = 0;
  a.forEach((k) => b.has(k) && inter++);
  return inter / (a.size + b.size - inter || 1);
}
