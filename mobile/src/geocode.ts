import { Platform } from 'react-native';
import { Waypoint } from './types';

// OSM Nominatim — fine for low-volume MVP use (1 req/s policy).
export async function geocode(q: string): Promise<Waypoint[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=us&q=${encodeURIComponent(q)}`;
  // Nominatim policy requires an identifying User-Agent; browsers set their own (and forbid overriding).
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (Platform.OS !== 'web') headers['User-Agent'] = 'MotoRoutes/0.1 (personal ride planner)';
  const res = await fetch(url, { headers });
  const j: any[] = await res.json();
  return j.map((r) => ({ lat: Number(r.lat), lng: Number(r.lon), label: r.display_name }));
}
