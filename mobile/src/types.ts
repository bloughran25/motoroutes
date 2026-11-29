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
