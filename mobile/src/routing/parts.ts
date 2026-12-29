import { PlannedRoute } from '../types';

/** Google Maps links hold about 9 stops, so rides that need more are split into parts. */
export const STOPS_PER_PART = 8;

/** Number of Google Maps links a ride needs: each has up to 8 stops plus its end point. */
export const mapsParts = (r: PlannedRoute) =>
  r.pins ? Math.max(1, Math.ceil((r.pins.length + 1) / (STOPS_PER_PART + 1))) : 1;
