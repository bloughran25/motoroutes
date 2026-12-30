import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { downloadGpx, fmtMiles, fmtTime } from '../export';
import { addRide, deleteRoute, getRides, getRoutes, uid, updateRide } from '../storage';
import BackupBox from '../components/BackupBox';
import RouteStatsLine from '../components/RouteStatsLine';
import { RideLog, SavedRoute } from '../types';
import { Button, colors, s } from '../ui';

const stars = (n: number) => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));

/** Logs a new ride, or edits `log` if given. */
function LogRideForm({ route, log, onDone }: { route: SavedRoute; log?: RideLog; onDone: () => void }) {
  const [date, setDate] = useState(log?.date ?? new Date().toLocaleDateString('en-CA')); // local YYYY-MM-DD
  const [duration, setDuration] = useState(String(log?.durationMin ?? Math.round(route.timeS / 60)));
  const [rating, setRating] = useState(log?.rating ?? 4);
  const [notes, setNotes] = useState(log?.notes ?? '');

  const submit = async () => {
    const entry = { id: log?.id ?? uid(), routeId: route.id, date, durationMin: Number(duration) || 0, rating, notes };
    await (log ? updateRide(entry) : addRide(entry));
    onDone();
  };

  return (
    <View style={{ gap: 8, borderTopWidth: 1, borderColor: colors.border, paddingTop: 10 }}>
      <View style={s.row}>
        <TextInput style={[s.input, { flex: 1, minWidth: 0 }]} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" />
        <TextInput style={[s.input, { width: 80 }]} value={duration} onChangeText={setDuration} keyboardType="numeric" placeholder="minutes" />
        <Text style={s.muted}>min</Text>
      </View>
      <View style={s.row}>
        <Text>How was it?</Text>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => setRating(n)}>
            <Text style={{ fontSize: 24, color: n <= rating ? '#f59f00' : colors.border }}>★</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        style={[s.input, { minHeight: 60 }]}
        multiline
        value={notes}
        onChangeText={setNotes}
        placeholder="Notes: traffic, road surface, gravel, good lunch stop, construction…"
      />
      <Button title={log ? 'Save changes' : 'Save ride log'} onPress={submit} />
    </View>
  );
}

export default function RidesScreen({ onOpen }: { onOpen: (r: SavedRoute) => void }) {
  const [routes, setRoutes] = useState<SavedRoute[]>([]);
  const [rides, setRides] = useState<RideLog[]>([]);
  const [logging, setLogging] = useState<string | null>(null); // the route being logged, or the log being edited
  const [sort, setSort] = useState<'recent' | 'rating' | 'short'>('recent');

  const refresh = useCallback(async () => {
    setRoutes(await getRoutes());
    setRides(await getRides());
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const ridesFor = (id: string) => rides.filter((r) => r.routeId === id);
  const avg = (id: string) => {
    const r = ridesFor(id);
    return r.length ? r.reduce((a, b) => a + b.rating, 0) / r.length : 0;
  };
  const sorted = [...routes].sort((a, b) =>
    sort === 'rating' ? avg(b.id) - avg(a.id) : sort === 'short' ? a.timeS - b.timeS : b.createdAt.localeCompare(a.createdAt),
  );

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, maxWidth: 760, width: '100%', alignSelf: 'center' }}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.h2}>My routes & rides</Text>
        <View style={s.row}>
          {(['recent', 'rating', 'short'] as const).map((k) => (
            <Pressable key={k} onPress={() => setSort(k)}>
              <Text style={{ color: sort === k ? colors.accent : colors.muted, fontWeight: sort === k ? '700' : '400' }}>
                {k === 'recent' ? 'Recent' : k === 'rating' ? 'Best rated' : 'Shortest'}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {!routes.length && <Text style={s.muted}>No saved routes yet. Plan one and hit "Save route".</Text>}

      {sorted.map((r) => {
        const logs = ridesFor(r.id);
        return (
          <View key={r.id} style={s.card}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={{ fontSize: 16, fontWeight: '700', flex: 1 }}>{r.name}</Text>
              {logs.length > 0 && <Text style={{ color: '#f59f00' }}>{stars(avg(r.id))}</Text>}
            </View>
            <Text style={s.muted}>
              {fmtMiles(r.distanceM)} · ~{fmtTime(r.timeS)} planned{r.roundTrip ? ' · loop' : ''} · ridden {logs.length}×
            </Text>
            <RouteStatsLine stats={r.stats} />
            <View style={[s.row, { flexWrap: 'wrap' }]}>
              <Button title="View & ride" kind="secondary" onPress={() => onOpen(r)} />
              <Button title="GPX" kind="secondary" onPress={() => downloadGpx(r, r.name)} />
              <Button title={logging === r.id ? 'Cancel' : 'Log a ride'} onPress={() => setLogging(logging === r.id ? null : r.id)} />
              <Button title="Delete" kind="danger" onPress={async () => { await deleteRoute(r.id); refresh(); }} />
            </View>
            {logging === r.id && <LogRideForm route={r} onDone={() => { setLogging(null); refresh(); }} />}
            {logs.map((l) => logging === l.id ? (
              <View key={l.id} style={{ gap: 8 }}>
                <LogRideForm route={r} log={l} onDone={() => { setLogging(null); refresh(); }} />
                <Button title="Cancel" kind="secondary" onPress={() => setLogging(null)} />
              </View>
            ) : (
              <View key={l.id} style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: 6 }}>
                <View style={[s.row, { justifyContent: 'space-between' }]}>
                  <Text style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '600' }}>{l.date}</Text> · {l.durationMin} min ·{' '}
                    <Text style={{ color: '#f59f00' }}>{stars(l.rating)}</Text>
                  </Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Edit ride log from ${l.date}`} onPress={() => setLogging(l.id)} style={{ paddingVertical: 10, paddingHorizontal: 12 }}>
                    <Text style={{ color: colors.accent, fontWeight: '600' }}>Edit</Text>
                  </Pressable>
                </View>
                {!!l.notes && <Text style={s.muted}>{l.notes}</Text>}
              </View>
            ))}
          </View>
        );
      })}

      <BackupBox onRestored={refresh} />
    </ScrollView>
  );
}
