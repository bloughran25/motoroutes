import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, TextInput, View, useWindowDimensions } from 'react-native';
import FoodAlong from '../components/FoodAlong';
import MapsButtons from '../components/MapsButtons';
import PlaceSearch from '../components/PlaceSearch';
import PlacesAlong from '../components/PlacesAlong';
import RouteMap from '../components/RouteMap';
import RouteStatsLine from '../components/RouteStatsLine';
import { SavedStartButtons, SaveStart } from '../components/SavedStarts';
import { fmtMiles, fmtTime } from '../export';
import { planRoute } from '../routing/brouter';
import { addPins } from '../routing/local';
import { compass, LoopCandidate, LoopTarget, loopProblem, suggestLoops, targetMeters } from '../routing/loops';
import { FOOD_WINDOW_MIN, foodAlong, loadFood, loadPlaces, PLACE_KINDS, placesAlong, placesBonus, reach, thin, useFood, usePlaces } from '../places';
import { addPlace, addRoute, deletePlace, getPlaces, getRoutes, uid } from '../storage';
import { PlaceKind, PlannedRoute, RideShape, SavedPlace, SavedRoute, Waypoint } from '../types';
import { Button, colors, s } from '../ui';

const ROUGH_LOCATION_M = 150; // GPS is usually within 50 m; more than this can be the wrong road
const LOOP_COLORS = ['#e8590c', '#1c7ed6', '#7048e8', '#2b8a3e', '#c2255c', '#5c3d2e'];
const toNumber = (s: string) => Number(s.trim().replace(',', '.'));
type Mode = 'loop' | 'p2p';

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <View style={{ flexDirection: 'row', borderWidth: 1, borderColor: colors.border, borderRadius: 8, overflow: 'hidden' }}>
      {options.map(([k, label]) => (
        <Pressable key={k} onPress={() => onChange(k)} style={{ flex: 1, padding: 8, alignItems: 'center', backgroundColor: value === k ? colors.text : '#fff' }}>
          <Text style={{ color: value === k ? '#fff' : colors.text, fontWeight: '600' }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function SaveBox({ route, defaultName, onSaved }: { route: PlannedRoute; defaultName: string; onSaved: () => void }) {
  const [name, setName] = useState(defaultName);
  useEffect(() => setName(defaultName), [defaultName]);
  return (
    <View style={{ gap: 8 }}>
      <MapsButtons route={route} name={name} atStart={route.waypoints[0]?.label === 'My location'} />
      <TextInput style={s.input} placeholder="Name this route" value={name} onChangeText={setName} />
      <Button
        title="Save route"
        onPress={async () => {
          await addRoute({ ...route, id: uid(), name: name.trim() || `Ride ${new Date().toLocaleDateString()}`, createdAt: new Date().toISOString() });
          onSaved();
        }}
      />
    </View>
  );
}

export default function PlanScreen({ initial, onSaved }: { initial?: SavedRoute | null; onSaved: () => void }) {
  const { width: winW, height: winH } = useWindowDimensions();
  const wide = winW > 820;
  const [mode, setMode] = useState<Mode>('loop');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  const [places, setPlaces] = useState<SavedPlace[]>([]);
  useEffect(() => { getPlaces().then(setPlaces).catch(() => {}); }, []);

  // Loop mode
  const [start, setStart] = useState<Waypoint | null>(null);
  // Where to centre the map after a search or GPS fix (not after a map tap).
  const [focus, setFocus] = useState<Waypoint | undefined>();
  const [accuracyM, setAccuracyM] = useState<number | undefined>();
  const [shape, setShape] = useState<RideShape>('loop');
  const [offerOutback, setOfferOutback] = useState(false);
  const [targetKind, setTargetKind] = useState<LoopTarget['kind']>('minutes');
  const [hours, setHours] = useState('2');
  const [minMiles, setMinMiles] = useState('50');
  const [maxMiles, setMaxMiles] = useState('70');
  const [favorPlaces, setFavorPlaces] = useState(false);
  const [wantFood, setWantFood] = useState(false);
  const [foodHours, setFoodHours] = useState('1');
  const foodMin = wantFood && toNumber(foodHours) > 0 ? toNumber(foodHours) * 60 : null;
  const [nearby, setNearby] = useState<string[]>([]); // what's along each suggestion, in icons
  const [loops, setLoops] = useState<LoopCandidate[]>([]);
  const [sel, setSel] = useState(0);
  const [hid, setHid] = useState(false);
  const [notice, setNotice] = useState('');

  // Point-to-point mode
  const [waypoints, setWaypoints] = useState<Waypoint[]>([]);
  const [roundTrip, setRoundTrip] = useState(false);
  const [route, setRoute] = useState<PlannedRoute | null>(null);

  // Viewing a saved route
  const [viewing, setViewing] = useState<SavedRoute | null>(null);
  useEffect(() => { if (initial) setViewing(initial); }, [initial]);

  // Places to stop along whichever ride is showing
  const shown = viewing ?? (mode === 'loop' ? loops[sel] : route) ?? null;
  const stops = usePlaces(shown?.coords);
  const [kinds, setKinds] = useState<PlaceKind[]>(PLACE_KINDS.map((k) => k.kind));
  const food = useFood(shown, foodMin);
  const visibleStops = [...stops.filter((p) => kinds.includes(p.kind)), ...food.places.filter((p) => Math.abs(p.minutes! - foodMin!) <= FOOD_WINDOW_MIN).slice(0, 10)];
  const foodControls = (
    <>
      <View style={s.row}>
        <Switch value={wantFood} onValueChange={setWantFood} accessibilityLabel="Stop for food" />
        <Text style={{ flex: 1 }}>Stop for casual food</Text>
      </View>
      {wantFood && (
        <View style={s.row}>
          <Text>After about</Text>
          <TextInput style={[s.input, { width: 64 }]} value={foodHours} onChangeText={setFoodHours} keyboardType="decimal-pad" accessibilityLabel="Hours until food" />
          <Text>hours of riding</Text>
        </View>
      )}
    </>
  );
  const foodPanel = shown && foodMin && food.ready
    ? <FoodAlong key={`${shown.distanceM}:${foodMin}`} places={food.places} afterMin={foodMin} rideS={shown.timeS} onPick={(p) => setFocus({ lat: p.lat, lng: p.lng })} />
    : null;
  const placesPanel = <PlacesAlong key={shown ? `${shown.coords.length}:${shown.distanceM}` : ''} places={stops} kinds={kinds} onKinds={setKinds} onPick={(p) => setFocus({ lat: p.lat, lng: p.lng })} />;

  const pickStart = (w: Waypoint) => { setStart(w); setLoops([]); setViewing(null); setAccuracyM(undefined); };
  const findStart = (w: Waypoint, accuracy?: number) => { pickStart(w); setFocus(w); setAccuracyM(accuracy); };
  const changeWaypoints = (w: Waypoint[]) => { setWaypoints(w); setRoute(null); setViewing(null); };

  const changeShape = (v: RideShape) => { setShape(v); setLoops([]); setErr(''); setOfferOutback(false); };
  const findLoops = async (shape: RideShape) => {
    if (!start) return;
    setOfferOutback(false);
    let target: LoopTarget;
    if (targetKind === 'minutes') {
      if (!(toNumber(hours) > 0)) return setErr('Enter how long you want to ride.');
      target = { kind: 'minutes', value: toNumber(hours) * 60 };
    } else {
      const a = toNumber(minMiles), b = toNumber(maxMiles);
      if (!(a > 0 && b > 0)) return setErr('Enter the fewest and most miles you want to ride.');
      target = { kind: 'miles', min: Math.min(a, b), max: Math.max(a, b) };
    }
    setErr(''); setLoops([]);
    try {
      const saved = (await getRoutes()).map((r) => r.coords);
      // Places and food are extras: if the lists don't load, still suggest rides.
      setBusy('Loading places…');
      const places = await loadPlaces().catch(() => null);
      const eats = foodMin ? await loadFood(reach(start, targetMeters(target))).catch(() => null) : null;
      const bonus = ({ coords, timeS }: PlannedRoute, few = thin(coords)) =>
        (favorPlaces && places ? placesBonus(placesAlong(few, places)) : 0)
        + (eats && foodMin && foodAlong({ coords: few, timeS }, eats, foodMin).some((p) => Math.abs(p.minutes! - foodMin) <= FOOD_WINDOW_MIN) ? 1.5 : 0);
      const { loops: res, hidSaved } = await suggestLoops(start, target, setBusy, 6, saved, shape, (favorPlaces && places) || eats ? bonus : undefined);
      setHid(hidSaved);
      setNearby(res.map((r) => {
        const near = places ? placesAlong(r.coords, places) : [];
        return PLACE_KINDS.map((k) => ({ icon: k.icon, n: near.filter((p) => p.kind === k.kind).length }))
          .filter((k) => k.n).map((k) => `${k.icon} ${k.n}`).join('   ');
      }));
      if (!res.length) setErr(`No new ${shape === 'loop' ? 'loops' : 'rides'} found from here that stay off the main highways. Try a different length, or start from a side street nearby.`);
      const problem = res.length ? loopProblem(res[0], target, shape) : null;
      setOfferOutback(shape === 'loop' && (res.length < 3 || problem === 'length' || problem === 'backtracks'));
      setNotice(
        problem === 'backtracks'
          ? "We couldn't find a true loop of about that length from here, so this ride comes back partly on the same roads. Where roads are few, a longer ride often works better."
          : problem === 'length'
            ? `We couldn't find a ${shape === 'loop' ? 'true loop' : 'ride'} of about that length from here. The closest we found: ${fmtMiles(res[0].distanceM)}, about ${fmtTime(res[0].timeS)}.`
            : problem === 'busy'
              ? `We couldn't find a ${shape === 'loop' ? 'loop' : 'ride'} here that's at least 90% on roads of 40 mph or less with one lane each way. These are the calmest we found.`
              : '');
      setLoops(res); setSel(0);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy('');
    }
  };

  const doRoute = async () => {
    setBusy('Routing…'); setErr('');
    try { setRoute(addPins(await planRoute(waypoints, roundTrip))); } catch (e: any) { setErr(e.message); } finally { setBusy(''); }
  };

  const selected = loops[sel];
  const startName = start?.label?.split(',')[0] ?? 'Home';

  const loopPanel = (
    <>
      <Text style={s.muted}>Pick where you're starting and how long you want to ride. We'll suggest rides on single-lane, low-traffic, scenic roads.</Text>
      <Text style={{ fontWeight: '700' }}>Start</Text>
      {start ? (
        <>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text numberOfLines={1} style={{ flex: 1 }}>{start.label ?? `${start.lat.toFixed(4)}, ${start.lng.toFixed(4)}`}</Text>
            <Pressable onPress={() => { setStart(null); setLoops([]); }}><Text style={{ color: colors.muted }}>change</Text></Pressable>
          </View>
          {accuracyM !== undefined && accuracyM > ROUGH_LOCATION_M && (
            <Text style={{ color: '#c92a2a' }}>
              Your phone only gave a rough location (within about {fmtMiles(accuracyM)}). Tap the map where you really are.
            </Text>
          )}
          <SaveStart
            key={`${start.lat},${start.lng}`}
            start={start}
            places={places}
            onAdd={async (name) => {
              await addPlace({ id: uid(), name, lat: start.lat, lng: start.lng });
              setPlaces(await getPlaces());
            }}
            onRemove={async (id) => { await deletePlace(id); setPlaces(await getPlaces()); }}
          />
          {!loops.length && <Text style={s.muted}>Green dot in the wrong place? Tap the right spot on the map.</Text>}
        </>
      ) : (
        <>
          <SavedStartButtons places={places} onPick={findStart} />
          <PlaceSearch placeholder="Address or town…" onPick={findStart} showLocate />
          <Text style={s.muted}>…or click the map.</Text>
        </>
      )}

      <Text style={{ fontWeight: '700' }}>What kind of ride?</Text>
      <Segmented value={shape} options={[['loop', 'Full loop'], ['outback', 'Out and back']]} onChange={changeShape} />
      {shape === 'outback' && <Text style={s.muted}>Out to a turnaround and back, with little loops where there's a good side road. Best for short rides.</Text>}

      <Text style={{ fontWeight: '700' }}>How long?</Text>
      <View style={s.row}>
        {targetKind === 'minutes' ? (
          <TextInput style={[s.input, { width: 80 }]} value={hours} onChangeText={setHours} keyboardType="decimal-pad" accessibilityLabel="Hours" />
        ) : (
          <>
            <TextInput style={[s.input, { width: 56 }]} value={minMiles} onChangeText={setMinMiles} keyboardType="numeric" accessibilityLabel="Fewest miles" />
            <Text>to</Text>
            <TextInput style={[s.input, { width: 56 }]} value={maxMiles} onChangeText={setMaxMiles} keyboardType="numeric" accessibilityLabel="Most miles" />
          </>
        )}
        <View style={{ flex: 1 }}>
          <Segmented value={targetKind} options={[['minutes', 'hours'], ['miles', 'miles']]} onChange={setTargetKind} />
        </View>
      </View>

      <View style={s.row}>
        <Switch value={favorPlaces} onValueChange={(v) => { setFavorPlaces(v); setLoops([]); }} accessibilityLabel="Favor rides with places to stop" />
        <Text style={{ flex: 1 }}>Favor rides with places to stop</Text>
      </View>
      {foodControls}

      <Button title={busy ? busy : shape === 'loop' ? 'Suggest loops' : 'Suggest rides'} onPress={() => findLoops(shape)} disabled={!!busy || !start} />
      {!!busy && <ActivityIndicator color={colors.accent} />}

      {!!notice && loops.length > 0 && <Text style={{ color: '#c92a2a' }}>{notice}</Text>}
      {offerOutback && !busy && <Button title="Show out and back rides" kind="secondary" onPress={() => { changeShape('outback'); findLoops('outback'); }} />}
      {loops.map((l, i) => (
        <Pressable key={i} onPress={() => setSel(i)} style={[s.card, { borderColor: i === sel ? LOOP_COLORS[i] : colors.border, borderWidth: i === sel ? 2 : 1 }]}>
          <View style={s.row}>
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: LOOP_COLORS[i] }} />
            <Text style={{ fontWeight: '700', flex: 1 }}>{shape === 'loop' ? 'Loop' : 'Ride'} {i + 1} · heads {compass(l.bearing)}</Text>
            <Text style={{ fontWeight: '700' }}>{fmtMiles(l.distanceM)} · ~{fmtTime(l.timeS)}</Text>
          </View>
          <RouteStatsLine stats={l.stats} />
          {!!nearby[i] && <Text>{nearby[i]}</Text>}
        </Pressable>
      ))}
      {loops.length > 0 && (
        <Text style={s.muted}>
          {hid ? "Rides you've already saved are left out. " : ''}
          Not every road's speed limit is on record. Where it's missing, we go by the type of road.
        </Text>
      )}
      {selected && foodPanel}
      {selected && placesPanel}
      {selected && <SaveBox route={selected} defaultName={`${startName} ${compass(selected.bearing)} ${shape === 'loop' ? 'loop' : 'out and back'} (${fmtMiles(selected.distanceM)})`} onSaved={onSaved} />}
    </>
  );

  const p2pPanel = (
    <>
      <Text style={s.muted}>Click the map or search to add stops in order.</Text>
      {!waypoints.length && <SavedStartButtons places={places} onPick={(w) => changeWaypoints([w])} />}
      <PlaceSearch placeholder="Add a stop…" onPick={(w) => changeWaypoints([...waypoints, w])} />
      <View style={{ gap: 6 }}>
        {waypoints.map((w, i) => (
          <View key={i} style={[s.row, { justifyContent: 'space-between' }]}>
            <Text numberOfLines={1} style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700' }}>{i === 0 ? 'Start' : `Stop ${i}`}: </Text>
              {w.label ?? `${w.lat.toFixed(4)}, ${w.lng.toFixed(4)}`}
            </Text>
            <Pressable onPress={() => changeWaypoints(waypoints.filter((_, j) => j !== i))}>
              <Text style={{ color: colors.muted, paddingHorizontal: 6 }}>✕</Text>
            </Pressable>
          </View>
        ))}
      </View>
      <View style={s.row}>
        <Switch value={roundTrip} onValueChange={(v) => { setRoundTrip(v); setRoute(null); }} />
        <Text>Return to start</Text>
      </View>
      <View style={s.row}>
        <Button title={busy || 'Get route'} onPress={doRoute} disabled={!!busy || waypoints.length < 2} style={{ flex: 1 }} />
        <Button title="Clear" kind="secondary" onPress={() => changeWaypoints([])} />
      </View>
      {route && (
        <View style={s.card}>
          <Text style={{ fontSize: 16, fontWeight: '700' }}>{fmtMiles(route.distanceM)} · ~{fmtTime(route.timeS)}</Text>
          <RouteStatsLine stats={route.stats} />
          {foodControls}
          {foodPanel}
          {placesPanel}
          <SaveBox route={route} defaultName="" onSaved={onSaved} />
        </View>
      )}
    </>
  );

  const viewingPanel = viewing && (
    <View style={s.card}>
      <Text style={{ fontSize: 16, fontWeight: '700' }}>{viewing.name}</Text>
      <Text>{fmtMiles(viewing.distanceM)} · ~{fmtTime(viewing.timeS)}</Text>
      <RouteStatsLine stats={viewing.stats} />
      {foodControls}
      {foodPanel}
      {placesPanel}
      <MapsButtons route={viewing} name={viewing.name} />
      <Button title="Close" kind="secondary" onPress={() => setViewing(null)} />
    </View>
  );

  const panel = (
    <ScrollView style={wide ? { flexGrow: 0, width: 380 } : { flex: 1 }} contentContainerStyle={{ padding: 14, gap: 12 }}>
      {viewingPanel || (
        <>
          <Segmented value={mode} options={[['loop', 'Day ride'], ['p2p', 'Point to point']]} onChange={(m) => { setMode(m); setErr(''); }} />
          {mode === 'loop' ? loopPanel : p2pPanel}
          {!!err && <Text style={{ color: '#c92a2a' }}>{err}</Text>}
        </>
      )}
    </ScrollView>
  );

  const mapProps = viewing
    ? { waypoints: viewing.waypoints.slice(0, 1), coords: viewing.coords, focus }
    : mode === 'loop'
      ? {
          waypoints: start ? [start] : [],
          focus,
          routes: loops.map((l, i) => ({ coords: l.coords, color: LOOP_COLORS[i], selected: i === sel })),
          onPress: (p: Waypoint) => !loops.length && pickStart(p),
          onRoutePress: setSel,
        }
      : { waypoints, coords: route?.coords, focus, onPress: (p: Waypoint) => changeWaypoints([...waypoints, p]) };

  return (
    // Wide screens: form on the left, map on the right.
    // Phones: map on top (~40% of the screen), form and results scroll underneath.
    <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column' }}>
      {wide && panel}
      <RouteMap {...mapProps} places={visibleStops} style={wide ? undefined : { flex: 0, height: Math.round(winH * 0.4), minHeight: 220 }} />
      {!wide && panel}
    </View>
  );
}
