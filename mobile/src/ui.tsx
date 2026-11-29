import { Pressable, StyleSheet, Text, ViewStyle } from 'react-native';

export const colors = { accent: '#e8590c', text: '#212529', muted: '#868e96', border: '#dee2e6', bg: '#f8f9fa' };

export function Button({ title, onPress, kind = 'primary', disabled, style }: {
  title: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger'; disabled?: boolean; style?: ViewStyle;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[s.btn, kind === 'primary' ? s.primary : kind === 'danger' ? s.danger : s.secondary, disabled && { opacity: 0.5 }, style]}
    >
      <Text style={[s.btnText, kind !== 'primary' && { color: kind === 'danger' ? '#c92a2a' : colors.text }]}>{title}</Text>
    </Pressable>
  );
}

export const s = StyleSheet.create({
  btn: { paddingVertical: 9, paddingHorizontal: 14, borderRadius: 8, alignItems: 'center' },
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  danger: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#ffc9c9' },
  btnText: { color: '#fff', fontWeight: '600' },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 9, backgroundColor: '#fff', fontSize: 15 },
  h2: { fontSize: 18, fontWeight: '700', color: colors.text },
  muted: { color: colors.muted, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 8 },
});
