import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { backUp, describe, NotABackup, restore } from '../backup';
import { Button, s } from '../ui';

/** Save everything on this phone to a file, and load it back. */
export default function BackupBox({ onRestored }: { onRestored: () => void }) {
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  if (Platform.OS !== 'web') return null;

  const save = async () => {
    setMsg(null);
    try {
      const r = await backUp();
      if (r === 'cancelled') return;
      setMsg({ text: r === 'empty' ? 'Nothing to back up yet. Save a route or a start first.'
        : `${r.how === 'shared' ? 'Backup made' : 'Backup file downloaded'}: ${describe(r.counts)}.` });
    } catch {
      setMsg({ text: "Couldn't make the backup. Please try again.", bad: true });
    }
  };

  const pick = () => {
    setMsg(null);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    // iPhones can drop a file picker that isn't on the page.
    input.style.display = 'none';
    document.body.appendChild(input);
    input.oncancel = () => input.remove();
    input.onchange = async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      try {
        const { added, noRoom } = await restore(await file.text());
        const got = describe(added);
        setMsg({ text: (got ? `Added ${got}.` : noRoom.length ? 'Nothing was added.' : 'Everything in that backup is already here.')
          + (noRoom.length ? ` No room for the saved start${noRoom.length > 1 ? 's' : ''} ${noRoom.map((n) => `“${n}”`).join(' and ')}: you already have 2.` : '') });
        onRestored();
      } catch (e) {
        setMsg({ text: e instanceof NotABackup ? "That file isn't a Biker's Detour backup." : "Couldn't load that backup. Your saved rides here haven't been removed.", bad: true });
      }
    };
    input.click();
  };

  return (
    <View style={s.card}>
      <Text style={{ fontWeight: '700' }}>Backup</Text>
      <Text style={s.muted}>Your routes, ride logs and saved starts are only on this phone. Save them to a file now and then, and keep it somewhere safe like Files or email.</Text>
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        <Button title="Back up my rides" onPress={save} />
        <Button title="Load a backup" kind="secondary" onPress={pick} />
      </View>
      {msg && <Text accessibilityRole="alert" style={msg.bad ? { color: '#c92a2a' } : undefined}>{msg.text}</Text>}
      <Text style={s.muted}>Loading a backup only adds to what's here; it never removes anything. The file includes your saved starts, so only send it to someone you trust.</Text>
    </View>
  );
}
