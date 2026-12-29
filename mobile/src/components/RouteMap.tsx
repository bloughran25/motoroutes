import { useEffect, useRef } from 'react';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { placeKey } from '../places';
import { LatLng } from '../types';
import { MapRoute, RouteMapProps } from './RouteMap.types';

// Native map (Apple Maps on iOS / Google on Android via react-native-maps, bundled in Expo Go).
// Web uses RouteMap.web.tsx (Leaflet).
const toRN = (p: LatLng) => ({ latitude: p.lat, longitude: p.lng });

export default function RouteMap({ waypoints = [], coords, routes = [], focus, places = [], onPress, onRoutePress, style }: RouteMapProps) {
  const ref = useRef<MapView>(null);
  const all: MapRoute[] = coords ? [{ coords, color: '#e8590c', selected: true }] : routes;
  const order = all.map((r, i) => ({ r, i })).sort((a, b) => Number(!!a.r.selected) - Number(!!b.r.selected));
  const fit = all.flatMap((r) => r.coords);
  const sig = fit.length ? `${fit.length}:${fit[0].lat}:${fit[fit.length - 1].lng}` : '';

  useEffect(() => {
    if (fit.length > 1) {
      // Thin the polyline for fitting; thousands of points are unnecessary.
      const step = Math.max(1, Math.floor(fit.length / 200));
      ref.current?.fitToCoordinates(fit.filter((_, i) => i % step === 0).map(toRN), {
        edgePadding: { top: 40, right: 40, bottom: 40, left: 40 },
        animated: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  useEffect(() => {
    if (focus) ref.current?.animateToRegion({ ...toRN(focus), latitudeDelta: 0.02, longitudeDelta: 0.02 });
  }, [focus]);

  return (
    <MapView
      ref={ref}
      style={[{ flex: 1, minHeight: 300 }, style]}
      initialRegion={{ latitude: 40.85, longitude: -74.5, latitudeDelta: 0.5, longitudeDelta: 0.5 }}
      onPress={(e) => {
        const c = e.nativeEvent.coordinate;
        onPress?.({ lat: c.latitude, lng: c.longitude });
      }}
    >
      {order.map(({ r, i }) => (
        <Polyline
          key={`${i}-${r.selected}-${r.coords.length}`}
          coordinates={r.coords.map(toRN)}
          strokeColor={r.selected ? r.color : `${r.color}73`}
          strokeWidth={r.selected ? 6 : 4}
          zIndex={r.selected ? 2 : 1}
          tappable
          onPress={() => onRoutePress?.(i)}
        />
      ))}
      {places.map((p) => <Marker key={placeKey(p)} coordinate={toRN(p)} title={p.name} pinColor="orange" />)}
      {waypoints.map((w, i) => (
        <Marker
          key={`${w.lat},${w.lng},${i}`}
          coordinate={toRN(w)}
          title={i === 0 ? 'Start' : `Stop ${i}`}
          pinColor={i === 0 ? 'green' : 'blue'}
        />
      ))}
    </MapView>
  );
}
