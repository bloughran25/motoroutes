import { StyleProp, ViewStyle } from 'react-native';
import { LatLng, Waypoint } from '../types';

export type MapRoute = { coords: LatLng[]; color: string; selected?: boolean };

export type RouteMapProps = {
  waypoints?: Waypoint[];
  /** Single highlighted route (point-to-point mode). */
  coords?: LatLng[];
  /** Multiple routes (loop suggestions). */
  routes?: MapRoute[];
  onPress?: (p: LatLng) => void;
  onRoutePress?: (index: number) => void;
  style?: StyleProp<ViewStyle>;
};
