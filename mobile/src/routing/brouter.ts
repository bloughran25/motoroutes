import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { LatLng, PlannedRoute, RideShape, RouteStats, Waypoint } from '../types';
import { curviness, overlap } from './geo';
import { planLocal } from './local';
import { MOTO_PROFILE } from './profile';

// Which routing server to use, in order:
//  1. EXPO_PUBLIC_BROUTER_URL, if set (e.g. an AWS endpoint later).
//  2. A local BRouter (routing-server/start.sh) on the machine serving the app, if it's running.
//     It has our profile installed as profiles/moto-twisty.brf. On a phone in Expo Go, the
//     "machine serving the app" is the dev computer's LAN IP (from the Metro hostUri).
//  3. Otherwise the public https://brouter.de server, uploading our profile at runtime.
//     Fine for light personal use, but it throttles heavy use (lots of loop searches).
const PUBLIC_BROUTER = 'https://brouter.de/brouter';
const NAMED_PROFILE = 'moto-twisty';

function localBrouter() {
  const host =
    Platform.OS === 'web'
      ? (globalThis as any).location?.hostname
      : Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host || 'localhost'}:17777/brouter`;
}

async function isUp(url: string, timeoutMs = 1500) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    await fetch(url, { signal: ctrl.signal }); // any HTTP response means the server is there
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

let serverPromise: Promise<string> | null = null;
function getServer(): Promise<string> {
  serverPromise ??= (async () => {
    if (process.env.EXPO_PUBLIC_BROUTER_URL) return process.env.EXPO_PUBLIC_BROUTER_URL;
    // Hosted over https (e.g. GitHub Pages): browsers block calls to a plain-http local
    // server, so go straight to the public one.
    const loc = (globalThis as any).location;
    if (Platform.OS === 'web' && loc?.protocol === 'https:') return PUBLIC_BROUTER;
    const local = localBrouter();
    return (await isUp(local)) ? local : PUBLIC_BROUTER;
  })();
  return serverPromise;
}

const isPublic = (base: string) => base.includes('brouter.de');

let uploadedProfile: Promise<string> | null = null;
function getProfile(base: string, forceUpload = false): Promise<string> {
  if (!isPublic(base)) return Promise.resolve(NAMED_PROFILE);
  if (uploadedProfile && !forceUpload) return uploadedProfile;
  uploadedProfile = fetch(`${base}/profile`, { method: 'POST', body: MOTO_PROFILE })
    .then((r) => r.json())
    .then((j) => {
      if (!j.profileid) throw new Error(`Profile upload failed: ${j.error ?? JSON.stringify(j)}`);
      return j.profileid as string;
    })
    .catch((e) => {
      uploadedProfile = null;
      throw e;
    });
  return uploadedProfile;
}

/** True if a failure means "too slow / overloaded" rather than "no road there". */
export const isServerBusy = (e: any) =>
  // Giving up on one request while others are quick means "no road there", not "busy".
  (e?.name === 'AbortError' && adaptiveTimeout() > 10000) || e instanceof TypeError || /watchdog|HTTP (403|429|50[234])/.test(e?.message ?? '');

// How long recent successful requests took, so we can tell "server is slow" from "no road there".
const recentMs: number[] = [];

/** Short cutoff when the server is answering quickly, patient when it's slow or not yet known. */
export function adaptiveTimeout() {
  if (recentMs.length < 2) return 25000;
  const median = [...recentMs].sort((a, b) => a - b)[Math.floor(recentMs.length / 2)];
  return Math.min(25000, Math.max(5000, 4 * median));
}

type Timeout = number | (() => number);

async function requestRoute(base: string, points: LatLng[], profile: string, timeout: Timeout = 20000) {
  const lonlats = points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join('|');
  const url = `${base}?lonlats=${lonlats}&profile=${profile}&alternativeidx=0&format=geojson`;
  // Unreachable waypoints make BRouter search ~17 s before failing; good routes take <2 s.
  const ctrl = new AbortController();
  const began = Date.now();
  // Re-check the limit while waiting: it may drop once other requests show the server is fast.
  const timer = setInterval(() => {
    if (Date.now() - began > (typeof timeout === 'number' ? timeout : timeout())) ctrl.abort();
  }, 250);
  let res: Response, text: string;
  try {
    res = await fetch(url, { signal: ctrl.signal });
    text = await res.text();
  } finally {
    clearInterval(timer);
  }
  if (!res.ok || !text.startsWith('{')) throw new Error(text.slice(0, 200) || `HTTP ${res.status}`);
  recentMs.push(Date.now() - began);
  if (recentMs.length > 10) recentMs.shift();
  return JSON.parse(text);
}

/** Road-mix stats from BRouter's per-segment WayTags messages. */
function roadMix(messages: string[][]): Pick<RouteStats, 'backRoadShare' | 'bigRoadShare'> {
  if (!messages?.length) return { backRoadShare: 0, bigRoadShare: 0 };
  const h = messages[0];
  const wi = h.indexOf('WayTags'), di = h.indexOf('Distance');
  let total = 0, back = 0, big = 0;
  for (const m of messages.slice(1)) {
    const t = m[wi], d = Number(m[di]);
    total += d;
    const hw = /highway=(\w+)/.exec(t)?.[1] ?? '';
    const lanes = Number(/lanes=(\d+)/.exec(t)?.[1] ?? 0);
    const oneway = /oneway=yes/.test(t);
    const multi = lanes >= 3 || (oneway && lanes >= 2);
    if (multi || /^(primary|trunk|motorway)/.test(hw)) big += d;
    else if (/^(tertiary|unclassified|secondary)/.test(hw)) back += d;
  }
  return { backRoadShare: total ? back / total : 0, bigRoadShare: total ? big / total : 0 };
}

export async function planRoute(waypoints: Waypoint[], roundTrip: boolean, timeout: Timeout = 20000, shape: RideShape = 'loop'): Promise<PlannedRoute> {
  if (waypoints.length < 2) throw new Error('Add at least a start and one more point.');
  const local = await planLocal(waypoints, roundTrip, shape);
  if (local) return local;

  // Outside the area we have road data for: ask a routing server.
  const points: LatLng[] = roundTrip ? [...waypoints, waypoints[0]] : waypoints;

  const base = await getServer();
  const pending = getProfile(base);
  const profile = await pending;
  let geo;
  try {
    geo = await requestRoute(base, points, profile, timeout);
  } catch (e: any) {
    if (!isPublic(base)) throw e;
    if (isServerBusy(e) && e.name !== 'AbortError') {
      // The server drops requests when overloaded: give it a moment, then try once more.
      await new Promise((r) => setTimeout(r, 2000));
      geo = await requestRoute(base, points, profile, timeout);
    } else if (/HTTP 500|profile/i.test(e.message ?? '')) {
      // Custom profiles expire on the public server (it answers a blank HTTP 500); re-upload once and retry. If another
      // request already re-uploaded it, use that one. Never re-upload just for being slow.
      geo = await requestRoute(base, points, await getProfile(base, uploadedProfile === pending), timeout);
    } else throw e;
  }

  const f = geo.features[0];
  const coords: LatLng[] = f.geometry.coordinates.map((c: number[]) => ({ lat: c[1], lng: c[0] }));
  return {
    waypoints,
    roundTrip,
    coords,
    distanceM: Number(f.properties['track-length']),
    timeS: Number(f.properties['total-time']),
    stats: { ...roadMix(f.properties.messages), curvinessDegPerMi: curviness(coords), overlap: overlap(coords),
      avgCost: Number(f.properties.cost) / Math.max(1, Number(f.properties['track-length'])),
    },
  };
}
