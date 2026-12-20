import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { api, ApiFailure, STATUS_LABEL, vnd, type OrderDetail, type OrderRow, type StockRow } from './api';
import { useSession } from './session';
import { Button, Field, RED, Row, s } from './ui';

const msg = (e: unknown) => (e instanceof ApiFailure ? e.message : 'Có lỗi xảy ra, vui lòng thử lại');
const when = (ms: number) => new Date(ms).toLocaleString('vi-VN');

export function Login() {
  const { signIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>Đăng nhập quản lý</Text>
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
      <Field label="Mật khẩu" value={password} onChangeText={setPassword} secureTextEntry />
      {err ? <Text style={s.err}>{err}</Text> : null}
      <Button title="Đăng nhập" busy={busy} onPress={async () => { setBusy(true); setErr(''); try { const r = await api.login(email.trim(), password); signIn(r.token, r.staff); } catch (e) { setErr(msg(e)); } finally { setBusy(false); } }} />
    </ScrollView>
  );
}

const FILTERS: [string, string][] = [['', 'Tất cả'], ['pending_confirm', 'Chờ xác nhận'], ['confirmed', 'Đã xác nhận'], ['packing', 'Đóng gói'], ['handed_over', 'Đã giao hãng'], ['shipping', 'Đang giao'], ['delivered', 'Đã giao']];

export function Orders({ open }: { open: (code: string) => void }) {
  const [status, setStatus] = useState('pending_confirm');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<OrderRow[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [err, setErr] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async (st: string, term: string) => {
    setErr('');
    try { const r = await api.orders(st, term, 1); setRows(r.rows); setCounts(r.counts); } catch (e) { setErr(msg(e)); setRows([]); }
  }, []);
  useEffect(() => { void load(status, q.trim()); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={s.screen}>
      <View style={{ padding: 12, gap: 8 }}>
        <Field label="Tìm mã đơn, tên, số điện thoại" value={q} onChangeText={setQ} returnKeyType="search" onSubmitEditing={() => load(status, q.trim())} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false}><Row>{FILTERS.map(([k, label]) => (
          <Pressable key={k} onPress={() => { setStatus(k); setRows(null); }} style={[s.card, status === k && { borderColor: RED }]}>
            <Text>{label}{k && counts[k] ? ` (${counts[k]})` : ''}</Text>
          </Pressable>
        ))}</Row></ScrollView>
      </View>
      {err ? <Text style={[s.err, { padding: 12 }]}>{err}</Text> : null}
      {!rows ? <ActivityIndicator color={RED} style={{ margin: 24 }} /> : (
        <FlatList data={rows} keyExtractor={(o) => o.code} contentContainerStyle={{ padding: 12, gap: 8 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(status, q.trim()); setRefreshing(false); }} />}
          ListEmptyComponent={<Text style={[s.muted, { textAlign: 'center', margin: 24 }]}>Không có đơn</Text>}
          renderItem={({ item }) => (
            <Pressable style={s.card} onPress={() => open(item.code)}>
              <Text style={{ fontWeight: '700' }}>{item.code} · {STATUS_LABEL[item.status] ?? item.status}</Text>
              <Text>{item.customer_name} · {item.customer_phone}</Text>
              <Text style={s.price}>{vnd(item.total)} <Text style={s.muted}>({item.payment_status === 'paid' ? 'đã thanh toán' : 'chưa thanh toán'})</Text></Text>
              <Text style={s.muted}>{when(item.created_at)}</Text>
            </Pressable>
          )} />
      )}
    </View>
  );
}

/** Các thao tác khả dụng theo trạng thái đơn và quyền của nhân viên. */
function actionsFor(d: OrderDetail, can: (p: string) => boolean): { key: string; label: string; perm: string; ask?: string }[] {
  const st = d.order.status; const out: { key: string; label: string; perm: string; ask?: string }[] = [];
  if (st === 'pending_confirm') out.push({ key: 'confirm', label: 'Xác nhận đơn', perm: 'orders.write' });
  if (d.order.payment_status === 'unpaid' && d.order.payment_method === 'bank_transfer' && ['pending_payment', 'pending_confirm', 'confirmed'].includes(st)) out.push({ key: 'paid', label: 'Đã nhận tiền chuyển khoản', perm: 'orders.write' });
  if (st === 'confirmed') out.push({ key: 'pack', label: 'Bắt đầu đóng gói', perm: 'shipments.write' });
  if (st === 'packing') out.push({ key: 'handover', label: 'Bàn giao cho shipper / giao tại cửa hàng', perm: 'shipments.write' });
  if (st === 'handed_over') out.push({ key: 'shipping', label: 'Đang giao', perm: 'shipments.write' });
  if (st === 'handed_over' || st === 'shipping') out.push({ key: 'delivered', label: 'Giao thành công', perm: 'shipments.write' });
  if (st === 'delivered') out.push({ key: 'completed', label: 'Hoàn tất đơn', perm: 'shipments.write' });
  return out.filter((a) => can(a.perm));
}

export function OrderScreen({ code }: { code: string }) {
  const { can } = useSession();
  const [d, setD] = useState<OrderDetail | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => { api.order(code).then(setD).catch((e) => setErr(msg(e))); }, [code]);
  useEffect(load, [load]);
  const run = async (key: string, body?: unknown) => { setBusy(key); setErr(''); try { await api.act(code, key, body); load(); } catch (e) { setErr(msg(e)); } finally { setBusy(''); } };
  if (!d) return err ? <View style={s.pad}><Text style={s.err}>{err}</Text></View> : <ActivityIndicator color={RED} style={{ margin: 24 }} />;
  const o = d.order;
  const canCancel = can('orders.write') && ['pending_payment', 'pending_confirm', 'confirmed', 'packing'].includes(o.status);
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <Text style={s.h1}>{o.code}</Text>
      <Text style={s.h2}>{STATUS_LABEL[o.status] ?? o.status}</Text>
      <View style={s.card}>
        <Text style={{ fontWeight: '600' }}>{o.customer_name} · {o.customer_phone}</Text>
        <Text>{[d.address.street, d.address.ward, d.address.provinceName].filter(Boolean).join(', ')}</Text>
        {o.customer_note ? <Text>Ghi chú: {o.customer_note}</Text> : null}
      </View>
      <View style={s.card}>
        {d.items.map((i, k) => <Text key={k}>{i.name} ({i.sku}) x{i.quantity} - {vnd(i.unit_price * i.quantity)}</Text>)}
        <Text>Phí ship: {vnd(o.shipping_fee)}{o.discount ? ` · Giảm: -${vnd(o.discount)}` : ''}</Text>
        <Text style={s.price}>Tổng: {vnd(o.total)} · {o.payment_status === 'paid' ? 'đã thanh toán' : 'chưa thanh toán'} ({o.payment_method})</Text>
      </View>
      {err ? <Text style={s.err}>{err}</Text> : null}
      {actionsFor(d, can).map((a) => <Button key={a.key} title={a.label} busy={busy === a.key} onPress={() => run(a.key)} />)}
      {canCancel ? <Button ghost title="Huỷ đơn" busy={busy === 'cancel'} onPress={() => Alert.alert('Huỷ đơn ' + o.code, 'Bạn chắc chắn muốn huỷ đơn này?', [{ text: 'Không' }, { text: 'Huỷ đơn', style: 'destructive', onPress: () => void run('cancel', { reason: 'Huỷ từ app quản lý' }) }])} /> : null}
      <View style={s.card}>
        <Text style={s.h2}>Lịch sử</Text>
        {d.events.map((e, k) => <Text key={k}>{when(e.created_at)} - {STATUS_LABEL[e.to_status] ?? e.to_status}{e.staff_name ? ` (${e.staff_name})` : ''}</Text>)}
        {d.notes.map((n, k) => <Text key={'n' + k} style={s.muted}>Ghi chú {n.staff_name ?? ''}: {n.body}</Text>)}
      </View>
    </ScrollView>
  );
}

export function Stock() {
  const { can } = useSession();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<StockRow[] | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const load = useCallback((term: string) => { setErr(''); api.stock(term, 1).then((r) => setRows(r.rows)).catch((e) => { setErr(msg(e)); setRows([]); }); }, []);
  useEffect(() => { load(''); }, [load]);
  const act = async (kind: 'receive' | 'count', r: StockRow) => {
    const n = Number(qty[r.variant_id]); setErr(''); setOk('');
    if (!Number.isInteger(n) || n < 0) { setErr('Nhập số nguyên hợp lệ'); return; }
    try { await (kind === 'receive' ? api.receive(r.variant_id, n) : api.count(r.variant_id, n)); setOk(kind === 'receive' ? 'Đã nhập kho' : 'Đã cập nhật tồn theo kiểm kê'); setQty((c) => ({ ...c, [r.variant_id]: '' })); load(q.trim()); } catch (e) { setErr(msg(e)); }
  };
  return (
    <View style={s.screen}>
      <View style={{ padding: 12 }}><Field label="Tìm tên hoặc mã SKU" value={q} onChangeText={setQ} returnKeyType="search" onSubmitEditing={() => load(q.trim())} /></View>
      {err ? <Text style={[s.err, { paddingHorizontal: 12 }]}>{err}</Text> : null}
      {ok ? <Text style={{ color: '#080', paddingHorizontal: 12 }}>{ok}</Text> : null}
      {!rows ? <ActivityIndicator color={RED} style={{ margin: 24 }} /> : (
        <FlatList data={rows} keyExtractor={(r) => r.variant_id} contentContainerStyle={{ padding: 12, gap: 8 }} keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <View style={s.card}>
              <Text style={{ fontWeight: '600' }}>{item.name} ({item.sku})</Text>
              <Text>Tồn: {item.on_hand ?? 'chưa nhập'} · Đang giữ: {item.reserved ?? 0}{item.allow_backorder ? ' · cho đặt khi hết' : ''}</Text>
              {can('inventory.write') ? <Row>
                <View style={{ flex: 1 }}><Field label="Số lượng" value={qty[item.variant_id] ?? ''} onChangeText={(v) => setQty((c) => ({ ...c, [item.variant_id]: v }))} keyboardType="number-pad" /></View>
                <Pressable onPress={() => act('receive', item)} style={[s.btn, { paddingHorizontal: 12 }]}><Text style={s.btnText}>Nhập</Text></Pressable>
                <Pressable onPress={() => act('count', item)} style={[s.btnGhost, { paddingHorizontal: 12 }]}><Text style={{ color: RED, fontWeight: '700' }}>Kiểm kê</Text></Pressable>
              </Row> : null}
            </View>
          )} />
      )}
    </View>
  );
}
