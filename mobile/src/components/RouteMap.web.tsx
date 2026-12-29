import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useEffect } from 'react';
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { LatLng } from '../types';
import { FOOD_ICON, PLACE_KINDS, placeKey } from '../places';
import { MapRoute, RouteMapProps } from './RouteMap.types';

function ClickHandler({ onPress }: { onPress?: RouteMapProps['onPress'] }) {
  useMapEvents({ click: (e) => onPress?.({ lat: e.latlng.lat, lng: e.latlng.lng }) });
  return null;
}

function FitBounds({ coords }: { coords: LatLng[] }) {
  const map = useMap();
  // Only refit when the set of routes actually changes, not on every re-render.
  const sig = coords.length ? `${coords.length}:${coords[0].lat}:${coords[coords.length - 1].lng}` : '';
  useEffect(() => {
    if (coords.length > 1) map.fitBounds(coords.map((c) => [c.lat, c.lng]), { padding: [30, 30] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, map]);
  return null;
}

function Focus({ at }: { at?: LatLng }) {
  const map = useMap();
  useEffect(() => { if (at) map.setView([at.lat, at.lng], 15); }, [at, map]);
  return null;
}

const placeIcon = (emoji: string) => L.divIcon({
  className: '', iconSize: [24, 24], iconAnchor: [12, 12],
  html: `<div style="width:24px;height:24px;border-radius:12px;background:#fff;box-shadow:0 1px 3px #0006;font-size:14px;line-height:24px;text-align:center">${emoji}</div>`,
});
const PLACE_ICONS = Object.fromEntries([...PLACE_KINDS, { kind: 'food', icon: FOOD_ICON }].map((k) => [k.kind, placeIcon(k.icon)]));

export default function RouteMap({ waypoints = [], coords, routes = [], focus, places = [], onPress, onRoutePress, style }: RouteMapProps) {
  const all: MapRoute[] = coords ? [{ coords, color: '#e8590c', selected: true }] : routes;
  // Draw unselected first so the selected route sits on top.
  const order = all.map((r, i) => ({ r, i })).sort((a, b) => Number(!!a.r.selected) - Number(!!b.r.selected));
  const fit = all.flatMap((r) => r.coords);

  return (
    <div style={{ flex: 1, minHeight: 300, ...(style as object) }}>
      <MapContainer center={[40.89, -74.48]} zoom={11} style={{ height: '100%', width: '100%' }}>
        <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <ClickHandler onPress={onPress} />
        <Focus at={focus} />
        <FitBounds coords={fit} />
        {order.map(({ r, i }) => (
          <Polyline
            key={`${i}-${r.selected}-${r.coords.length}`}
            positions={r.coords.map((c) => [c.lat, c.lng])}
            pathOptions={{ color: r.color, weight: r.selected ? 6 : 4, opacity: r.selected ? 1 : 0.45 }}
            eventHandlers={{ click: (e) => { e.originalEvent.stopPropagation(); onRoutePress?.(i); } }}
          />
        ))}
        {places.map((p) => (
          <Marker key={placeKey(p)} position={[p.lat, p.lng]} icon={PLACE_ICONS[p.kind]}>
            <Tooltip direction="top" offset={[0, -12]}>{p.name}</Tooltip>
          </Marker>
        ))}
        {waypoints.map((w, i) => (
          <CircleMarker
            key={`${w.lat},${w.lng},${i}`}
            center={[w.lat, w.lng]}
            radius={8}
            pathOptions={{ color: '#fff', weight: 2, fillColor: i === 0 ? '#2f9e44' : '#1c7ed6', fillOpacity: 1 }}
          >
            <Tooltip permanent direction="top" offset={[0, -8]}>{i === 0 ? 'Start' : String(i)}</Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  );
}
