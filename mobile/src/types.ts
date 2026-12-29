export type LatLng = { lat: number; lng: number };

export type Waypoint = LatLng & { label?: string };

export type RouteStats = {
  /** Share of distance on tertiary/unclassified/single-lane secondary roads (0..1). */
  backRoadShare: number;
  /** Share on primary or known multi-lane roads (0..1). */
  bigRoadShare: number;
  /** Degrees of heading change per mile, ignoring sharp intersection turns. */
  curvinessDegPerMi: number;
  /** Share of the route that re-traces itself (0 = perfect loop, 1 = pure out-and-back). */
  overlap: number;
  /** Share with a limit of 40 mph or less AND one lane each way (0..1). Missing for routes from a server. */
  calmShare?: number;
  /** Share whose speed limit isn't recorded, so calmShare rests on a guess from the road type. */
  unknownLimitShare?: number;
  /** Distance on roads recorded as unpaved, in metres. */
  unpavedM?: number;
  /** Share on main roads allowed as an exception (Rt 28 and 30 near Indian Lake). */
  mainRoadShare?: number;
  /** Longest unbroken stretch on a main highway, in metres. */
  highwayM?: number;
  /** BRouter profile cost per meter: lower = more scenic / less traffic / fewer lights. ~1.0 is ideal. */
  avgCost: number;
};

export type PlannedRoute = {
  waypoints: Waypoint[];
  roundTrip: boolean;
  coords: LatLng[];
  distanceM: number;
  timeS: number;
  stats?: RouteStats;
  /** Stops to give Google Maps so it stays on this route, and how much of it we expect it to follow (0..1). */
  pins?: LatLng[];
  pinShare?: number;
  /** Longest stretch of main highway we expect Google to use, in metres. */
  pinHighwayM?: number;
};

export type SavedRoute = PlannedRoute & {
  id: string;
  name: string;
  createdAt: string;
};

export type RideLog = {
  id: string;
  routeId: string;
  date: string; // local YYYY-MM-DD
  durationMin: number;
  rating: number; // 1-5
  notes: string;
};

/** A full loop, or out to a turnaround and back with little loops where side roads allow. */
export type RideShape = 'loop' | 'outback';

export type PlaceKind = 'waterfall' | 'view' | 'historic' | 'hike' | 'food';
/** Somewhere worth stopping near a ride. */
export interface Place {
  kind: PlaceKind; lat: number; lng: number; name: string;
  /** Hikes: total walk in miles, there and back. */
  walkMi?: number;
  /** Food: what sort of place, and minutes of riding before you reach it. */
  serves?: string; minutes?: number;
  /** How far into the ride, and how far off the route, in metres. */
  atM: number; offM: number;
}

/** A start the rider uses often. Kept only on their device. */
export interface SavedPlace { id: string; name: string; lat: number; lng: number }
