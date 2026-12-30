import { Alert, Linking, Platform } from 'react-native';
import { STOPS_PER_PART } from './routing/parts';
import { LatLng, PlannedRoute } from './types';

const ll = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

function haversine(a: LatLng, b: LatLng) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Pick n points evenly spaced by distance along the polyline (excluding ends). */
function sampleAlong(coords: LatLng[], n: number): LatLng[] {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + haversine(coords[i - 1], coords[i]));
  const total = cum[cum.length - 1];
  const out: LatLng[] = [];
  let j = 0;
  for (let k = 1; k <= n; k++) {
    const target = (total * k) / (n + 1);
    while (j < cum.length - 1 && cum[j] < target) j++;
    out.push(coords[j]);
  }
  return out;
}

/**
 * Google Maps link for one part of a ride (part 0 is the first; see mapsParts). The stops keep
 * Google on our roads; without them it takes faster ones.
 * - ride: turn-by-turn. Google only navigates from where the phone is, so there's no origin;
 *   the start is the first stop unless the rider is already there.
 * - preview: just the planned route, beginning at its own start. No live directions.
 */
export function googleMapsUrl(r: PlannedRoute, mode: 'ride' | 'preview', part = 0, atStart = false): string {
  const end = r.coords[r.coords.length - 1];
  const stops = r.pins?.length ? r.pins : sampleAlong(r.coords, STOPS_PER_PART);
  const all = [r.coords[0], ...stops, end];
  const from = part * (STOPS_PER_PART + 1);
  const leg = all.slice(from, from + STOPS_PER_PART + 2); // each part begins where the last one ended
  const start = leg[0], via = leg.slice(1, -1);
  if (mode === 'ride' && !atStart) via.unshift(start);
  return (
    `https://www.google.com/maps/dir/?api=1&travelmode=driving&avoid=highways` +
    (mode === 'ride' ? '&dir_action=navigate' : `&origin=${ll(start)}`) +
    `&destination=${ll(leg[leg.length - 1])}` +
    (via.length ? `&waypoints=${encodeURIComponent(via.map(ll).join('|'))}` : '')
  );
}

export function openInGoogleMaps(r: PlannedRoute, mode: 'ride' | 'preview', part = 0, atStart = false) {
  Linking.openURL(googleMapsUrl(r, mode, part, atStart));
}

export function toGpx(r: PlannedRoute, name: string): string {
  const pts = r.coords.map((p) => `<trkpt lat="${p.lat}" lon="${p.lng}"/>`).join('');
  const esc = name.replace(/[<>&"]/g, '');
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Biker's Detour" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc}</name><trkseg>${pts}</trkseg></trk></gpx>`;
}

export function downloadGpx(r: PlannedRoute, name: string) {
  if (Platform.OS !== 'web') {
    // TODO native: write file with expo-file-system and open the share sheet (expo-sharing) → OsmAnd.
    Alert.alert('GPX export', 'GPX export on the phone is coming soon. Use the web version for now.');
    return;
  }
  const blob = new Blob([toGpx(r, name)], { type: 'application/gpx+xml' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name.replace(/[^\w-]+/g, '_') || 'route'}.gpx`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export const fmtMiles = (m: number) => `${(m / 1609.34).toFixed(1)} mi`;
export const fmtTime = (s: number) => {
  const total = Math.round(s / 60);
  const h = Math.floor(total / 60), m = total % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
};
