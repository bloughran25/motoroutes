import { StyleProp, ViewStyle } from 'react-native';
import { LatLng, Place, Waypoint } from '../types';

export type MapRoute = { coords: LatLng[]; color: string; selected?: boolean };

export type RouteMapProps = {
  waypoints?: Waypoint[];
  /** Single highlighted route (point-to-point mode). */
  coords?: LatLng[];
  /** Multiple routes (loop suggestions). */
  routes?: MapRoute[];
  /** Centre the map here when it changes (e.g. a GPS fix). */
  focus?: LatLng;
  /** Places to stop, shown as small icons. */
  places?: Place[];
  onPress?: (p: LatLng) => void;
  onRoutePress?: (index: number) => void;
  style?: StyleProp<ViewStyle>;
};
