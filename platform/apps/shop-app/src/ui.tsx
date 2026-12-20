import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

export const RED = '#d70000';
export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  pad: { padding: 16, gap: 12 },
  h1: { fontSize: 22, fontWeight: '700', color: '#111' },
  h2: { fontSize: 17, fontWeight: '600', color: '#111' },
  muted: { color: '#666' },
  price: { color: RED, fontWeight: '700', fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  card: { borderWidth: 1, borderColor: '#e5e5e5', borderRadius: 10, padding: 12, gap: 6, backgroundColor: '#fff' },
  input: { borderWidth: 1, borderColor: '#ccc', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, backgroundColor: '#fff' },
  err: { color: RED },
  btn: { backgroundColor: RED, borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  btnGhost: { borderWidth: 1, borderColor: RED, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
});

export function Button({ title, onPress, busy, ghost, disabled }: { title: string; onPress: () => void; busy?: boolean; ghost?: boolean; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={busy || disabled ? undefined : onPress} style={[ghost ? s.btnGhost : s.btn, (busy || disabled) && { opacity: 0.5 }]}>
      {busy ? <ActivityIndicator color={ghost ? RED : '#fff'} /> : <Text style={ghost ? { color: RED, fontWeight: '700' } : s.btnText}>{title}</Text>}
    </Pressable>
  );
}
export function Field({ label, error, ...p }: TextInputProps & { label: string; error?: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={s.muted}>{label}</Text>
      <TextInput {...p} style={[s.input, error ? { borderColor: RED } : null]} />
      {error ? <Text style={s.err}>{error}</Text> : null}
    </View>
  );
}
export const Row = ({ children }: { children: ReactNode }) => <View style={s.row}>{children}</View>;
