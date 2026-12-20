import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { api, ApiFailure, vnd, type AuthOptions, type MyOrder } from './api';
import { useAuth } from './auth';
import { Button, Field, RED, s } from './ui';
import type { Nav } from './screens';

WebBrowser.maybeCompleteAuthSession();
const msg = (e: unknown) => (e instanceof ApiFailure ? e.message : 'Có lỗi xảy ra, vui lòng thử lại');

/** Nút Google chỉ được dựng khi máy chủ đã có Client ID, vì hook cần Client ID để khởi tạo. */
function GoogleButton({ ids, onError }: { ids: string[]; onError: (m: string) => void }) {
  const { signIn } = useAuth();
  const [busy, setBusy] = useState(false);
  const [, response, prompt] = Google.useIdTokenAuthRequest({ webClientId: ids[0], androidClientId: ids[1] ?? ids[0], iosClientId: ids[2] ?? ids[0] });
  useEffect(() => {
    if (response?.type !== 'success') { if (response?.type === 'error') onError('Không đăng nhập được bằng Google'); return; }
    const idToken = response.params.id_token;
    if (!idToken) return;
    setBusy(true);
    api.google(idToken).then((r) => signIn(r.token, r.account)).catch((e) => onError(msg(e))).finally(() => setBusy(false));
  }, [response]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Button ghost title="Đăng nhập bằng Google" busy={busy} onPress={() => void prompt()} />;
}

export function Account({ nav }: { nav: Nav }) {
  const { account, ready, signIn, signOut } = useAuth();
  const [opts, setOpts] = useState<AuthOptions | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [orders, setOrders] = useState<MyOrder[] | null>(null);
  useEffect(() => { api.authOptions().then(setOpts).catch((e) => setErr(msg(e))); }, []);
  useEffect(() => { if (account) api.myOrders().then(setOrders).catch((e) => setErr(msg(e))); }, [account]);
  if (!ready) return <ActivityIndicator style={{ margin: 24 }} color={RED} />;

  if (account) return (
    <ScrollView contentContainerStyle={s.pad}>
      <Text style={s.h1}>Tài khoản</Text>
      <Text>{account.email}</Text>
      <Text style={s.h2}>Đơn hàng của tôi</Text>
      {orders === null ? <ActivityIndicator color={RED} /> : null}
      {orders?.length === 0 ? <Text style={s.muted}>Chưa có đơn nào dùng email này.</Text> : null}
      {orders?.map((o) => (
        <Pressable key={o.code} style={s.card} onPress={() => nav.go({ name: 'myorder', code: o.code })}>
          <Text style={{ fontWeight: '600' }}>{o.code}</Text>
          <Text>{new Date(o.created_at).toLocaleDateString('vi-VN')} - {vnd(o.total)}</Text>
        </Pressable>
      ))}
      {err ? <Text style={s.err}>{err}</Text> : null}
      <Button ghost title="Đăng xuất" onPress={signOut} />
    </ScrollView>
  );

  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(msg(e)); } finally { setBusy(false); } };
  return (
    <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>Đăng nhập</Text>
      <Text style={s.muted}>Đăng nhập để xem lại các đơn đã đặt bằng email của bạn.</Text>
      {opts?.otp ? (
        <>
          <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" editable={!sent} />
          {sent ? <Field label="Mã 6 số trong email" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} /> : null}
          {!sent
            ? <Button title="Gửi mã đăng nhập" busy={busy} onPress={() => run(async () => { await api.requestOtp(email.trim()); setSent(true); })} />
            : <Button title="Đăng nhập" busy={busy} onPress={() => run(async () => { const r = await api.verifyOtp(email.trim(), code.trim()); signIn(r.token, r.account); })} />}
          {sent ? <Button ghost title="Đổi email hoặc gửi lại mã" onPress={() => { setSent(false); setCode(''); }} /> : null}
        </>
      ) : null}
      {opts?.google ? <GoogleButton ids={opts.googleClientIds} onError={setErr} /> : null}
      {opts && !opts.otp && !opts.google ? <Text style={s.muted}>Đăng nhập chưa được bật. Bạn vẫn đặt hàng và tra cứu đơn bình thường.</Text> : null}
      {err ? <Text style={s.err}>{err}</Text> : null}
      <View />
    </ScrollView>
  );
}
