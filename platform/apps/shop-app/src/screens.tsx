import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { api, ApiFailure, mediaUrl, vnd, type OrderView, type ProductCard, type ProductDetail, type Province, type Quote } from './api';
import { useAuth } from './auth';
import { useCart } from './cart';
import { Button, Field, RED, Row, s } from './ui';

export type Route =
  | { name: 'home' } | { name: 'detail'; slug: string } | { name: 'cart' } | { name: 'checkout' }
  | { name: 'order'; code: string; phone: string } | { name: 'track' } | { name: 'account' } | { name: 'myorder'; code: string };
export interface Nav { go: (r: Route) => void; back: () => void; reset: (r: Route) => void }
const msg = (e: unknown) => (e instanceof ApiFailure ? e.message : 'Có lỗi xảy ra, vui lòng thử lại');

export function Home({ nav }: { nav: Nav }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<ProductCard[] | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback((term: string) => { setErr(''); setList(null); api.products(term).then(setList).catch((e) => setErr(msg(e))); }, []);
  useEffect(() => { load(''); }, [load]);
  return (
    <View style={s.screen}>
      <View style={{ padding: 12 }}><Field label="Tìm sản phẩm" value={q} onChangeText={setQ} returnKeyType="search" onSubmitEditing={() => load(q.trim())} /></View>
      {err ? <View style={s.pad}><Text style={s.err}>{err}</Text><Button title="Thử lại" onPress={() => load(q.trim())} /></View> : null}
      {!list && !err ? <ActivityIndicator style={{ margin: 24 }} color={RED} /> : null}
      <FlatList
        data={list ?? []} numColumns={2} keyExtractor={(p) => p.id}
        contentContainerStyle={{ padding: 8 }} columnWrapperStyle={{ gap: 8 }}
        ListEmptyComponent={list ? <Text style={[s.muted, { textAlign: 'center', margin: 24 }]}>Không tìm thấy sản phẩm</Text> : undefined}
        renderItem={({ item }) => (
          <Pressable style={[s.card, { flex: 1, marginBottom: 8 }]} onPress={() => nav.go({ name: 'detail', slug: item.slug })}>
            {mediaUrl(item.image_key) ? <Image source={{ uri: mediaUrl(item.image_key)! }} style={{ width: '100%', aspectRatio: 1, borderRadius: 8, backgroundColor: '#f3f3f3' }} resizeMode="contain" /> : null}
            <Text numberOfLines={2} style={{ fontWeight: '600' }}>{item.name}</Text>
            <Text style={s.price}>{item.price_min > 0 ? vnd(item.price_min) : 'Liên hệ'}</Text>
            {!item.in_stock ? <Text style={s.muted}>Hết hàng</Text> : null}
          </Pressable>
        )}
      />
    </View>
  );
}

export function Detail({ slug, nav }: { slug: string; nav: Nav }) {
  const [p, setP] = useState<ProductDetail | null>(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState(0);
  const [added, setAdded] = useState(false);
  const { add } = useCart();
  useEffect(() => { api.product(slug).then(setP).catch((e) => setErr(msg(e))); }, [slug]);
  if (err) return <View style={s.pad}><Text style={s.err}>{err}</Text></View>;
  if (!p) return <ActivityIndicator style={{ margin: 24 }} color={RED} />;
  const v = p.variants[sel];
  const canBuy = !!v && v.price_retail > 0 && (v.available > 0 || v.allow_backorder === 1);
  return (
    <ScrollView contentContainerStyle={s.pad}>
      {p.images[0] ? <Image source={{ uri: mediaUrl(p.images[0].r2_key)! }} style={{ width: '100%', aspectRatio: 1, backgroundColor: '#f3f3f3' }} resizeMode="contain" /> : null}
      <Text style={s.h1}>{p.name}</Text>
      {p.short_description ? <Text style={s.muted}>{p.short_description}</Text> : null}
      {p.variants.length > 1 ? <Row>{p.variants.map((x, i) => (
        <Pressable key={x.id} onPress={() => setSel(i)} style={[s.card, i === sel && { borderColor: RED }]}><Text>{x.name ?? x.sku}</Text></Pressable>
      ))}</Row> : null}
      {v ? <Text style={[s.price, { fontSize: 22 }]}>{v.price_retail > 0 ? vnd(v.price_retail) : 'Liên hệ'}</Text> : null}
      {p.warranty_months > 0 ? <Text>Bảo hành {p.warranty_months} tháng</Text> : null}
      <Button title={canBuy ? (added ? 'Đã thêm vào giỏ ✓' : 'Thêm vào giỏ') : 'Tạm hết hàng'} disabled={!canBuy}
        onPress={() => { add({ variantId: v!.id, name: p.name + (v!.name ? ` - ${v!.name}` : ''), unitPrice: v!.price_retail }); setAdded(true); setTimeout(() => setAdded(false), 1500); }} />
      {added ? <Button ghost title="Xem giỏ hàng" onPress={() => nav.go({ name: 'cart' })} /> : null}
      {p.specs.length ? <View style={s.card}><Text style={s.h2}>Thông số</Text>{p.specs.map((x) => <Text key={x.name}>{x.name}: {x.value}</Text>)}</View> : null}
    </ScrollView>
  );
}

export function Cart({ nav }: { nav: Nav }) {
  const { items, setQty } = useCart();
  const total = items.reduce((n, i) => n + i.unitPrice * i.quantity, 0);
  if (!items.length) return <View style={s.pad}><Text style={s.h2}>Giỏ hàng trống</Text><Button title="Tiếp tục mua sắm" onPress={() => nav.reset({ name: 'home' })} /></View>;
  return (
    <ScrollView contentContainerStyle={s.pad}>
      {items.map((i) => (
        <View key={i.variantId} style={s.card}>
          <Text style={{ fontWeight: '600' }}>{i.name}</Text>
          <Row>
            <Text style={s.price}>{vnd(i.unitPrice)}</Text>
            <Pressable onPress={() => setQty(i.variantId, i.quantity - 1)} accessibilityLabel="Giảm"><Text style={{ fontSize: 24, paddingHorizontal: 12 }}>−</Text></Pressable>
            <Text>{i.quantity}</Text>
            <Pressable onPress={() => setQty(i.variantId, i.quantity + 1)} accessibilityLabel="Tăng"><Text style={{ fontSize: 24, paddingHorizontal: 12 }}>+</Text></Pressable>
            <Pressable onPress={() => setQty(i.variantId, 0)}><Text style={s.err}>Xoá</Text></Pressable>
          </Row>
        </View>
      ))}
      <Text style={s.h2}>Tạm tính: {vnd(total)}</Text>
      <Button title="Đặt hàng" onPress={() => nav.go({ name: 'checkout' })} />
    </ScrollView>
  );
}

const PAY_LABEL: Record<string, string> = { cod: 'Thanh toán khi nhận hàng (COD)', bank_transfer: 'Chuyển khoản ngân hàng (VietQR)', payos: 'Thanh toán online (PayOS)' };
const newKey = () => 'app' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

export function Checkout({ nav }: { nav: Nav }) {
  const { items, clear } = useCart();
  const { account } = useAuth();
  const [provinces, setProvinces] = useState<Province[]>([]);
  const [f, setF] = useState({ name: '', phone: '', email: account?.email ?? '', province: 'hcm', ward: '', street: '', coupon: '', note: '' });
  const [pay, setPay] = useState('cod');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const key = useRef(newKey()); // một khoá cho mỗi lần thanh toán: bấm nhiều lần vẫn chỉ ra 1 đơn
  const lines = items.map((i) => ({ variantId: i.variantId, quantity: i.quantity }));
  const set = (k: keyof typeof f) => (v: string) => setF((cur) => ({ ...cur, [k]: v }));

  useEffect(() => { api.provinces().then(setProvinces).catch(() => undefined); }, []);
  useEffect(() => { api.quote(lines, f.province, f.coupon.trim() || undefined).then((q) => { setQuote(q); setErr(''); }).catch((e) => setErr(msg(e))); }, [f.province, f.coupon, items]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    setBusy(true); setErr('');
    try {
      const o = await api.order({
        items: lines, customer: { name: f.name, phone: f.phone, email: f.email.trim() || undefined },
        shippingAddress: { recipientName: f.name, phone: f.phone, provinceCode: f.province, ward: f.ward, street: f.street },
        shippingOption: { carrier: 'store' }, paymentMethod: pay, couponCode: f.coupon.trim() || undefined, note: f.note.trim() || undefined, idempotencyKey: key.current,
      });
      clear();
      nav.reset({ name: 'order', code: o.code, phone: o.phone });
    } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  };
  if (!items.length) return <View style={s.pad}><Text>Giỏ hàng trống</Text></View>;
  return (
    <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>Thông tin giao hàng</Text>
      <Field label="Họ tên" value={f.name} onChangeText={set('name')} />
      <Field label="Số điện thoại" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
      <Field label="Email (không bắt buộc, để nhận xác nhận đơn)" value={f.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" />
      <Text style={s.muted}>Tỉnh/thành</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}><Row>{provinces.map((p) => (
        <Pressable key={p.code} onPress={() => set('province')(p.code)} style={[s.card, f.province === p.code && { borderColor: RED }]}><Text>{p.name}</Text></Pressable>
      ))}</Row></ScrollView>
      <Field label="Phường/xã" value={f.ward} onChangeText={set('ward')} />
      <Field label="Số nhà, tên đường" value={f.street} onChangeText={set('street')} />
      <Field label="Mã giảm giá" value={f.coupon} onChangeText={set('coupon')} autoCapitalize="characters" />
      <Field label="Ghi chú" value={f.note} onChangeText={set('note')} />
      <Text style={s.h2}>Thanh toán</Text>
      {(quote?.paymentMethods ?? ['cod']).map((m) => (
        <Pressable key={m} onPress={() => setPay(m)} style={[s.card, pay === m && { borderColor: RED }]}><Text>{PAY_LABEL[m] ?? m}</Text></Pressable>
      ))}
      {quote ? <View style={s.card}>
        <Text>Tạm tính: {vnd(quote.subtotal)}</Text>
        {quote.discount > 0 ? <Text>Giảm giá: -{vnd(quote.discount)}</Text> : null}
        <Text>Phí vận chuyển: {quote.shippingFee > 0 ? vnd(quote.shippingFee) : 'Miễn phí'}</Text>
        <Text style={s.price}>Tổng: {vnd(quote.total)}</Text>
      </View> : null}
      {err ? <Text style={s.err}>{err}</Text> : null}
      <Button title="Đặt hàng" busy={busy} onPress={submit} />
    </ScrollView>
  );
}

export function OrderScreen({ code, phone, nav }: { code: string; phone: string; nav: Nav }) {
  const [o, setO] = useState<OrderView | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { setErr(''); api.track(code, phone).then(setO).catch((e) => setErr(msg(e))); }, [code, phone]);
  useEffect(load, [load]);
  if (err) return <View style={s.pad}><Text style={s.err}>{err}</Text><Button title="Thử lại" onPress={load} /></View>;
  if (!o) return <ActivityIndicator style={{ margin: 24 }} color={RED} />;
  const pending = o.status === 'pending_payment';
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <Text style={s.h1}>Đơn {o.code}</Text>
      <Text style={s.h2}>{o.status_label}</Text>
      {o.items.map((i, k) => <Text key={k}>{i.name} x{i.quantity} - {vnd(i.unit_price * i.quantity)}</Text>)}
      <Text style={s.price}>Tổng: {vnd(o.total)}</Text>
      {pending && o.payment?.qr_url ? <View style={s.card}>
        <Text style={s.h2}>Quét mã để chuyển khoản</Text>
        <Image source={{ uri: o.payment.qr_url }} style={{ width: '100%', aspectRatio: 1 }} resizeMode="contain" />
        {o.payment.transfer_content ? <Text selectable>Nội dung chuyển khoản: {o.payment.transfer_content}</Text> : null}
      </View> : null}
      {pending && o.payment?.checkout_url ? <Button title="Thanh toán ngay" onPress={() => void Linking.openURL(o.payment!.checkout_url!)} /> : null}
      <View style={s.card}>{o.events.map((e, k) => <Text key={k}>{new Date(e.created_at).toLocaleString('vi-VN')} - {e.label}</Text>)}</View>
      {o.can_cancel ? <Button ghost title="Huỷ đơn" busy={busy} onPress={async () => { setBusy(true); try { await api.cancel(code, phone); load(); } catch (e) { setErr(msg(e)); } finally { setBusy(false); } }} /> : null}
      <Button ghost title="Làm mới" onPress={load} />
      <Button title="Về trang chủ" onPress={() => nav.reset({ name: 'home' })} />
    </ScrollView>
  );
}

export function Track({ nav }: { nav: Nav }) {
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <Text style={s.h1}>Tra cứu đơn hàng</Text>
      <Field label="Mã đơn" value={code} onChangeText={setCode} autoCapitalize="characters" />
      <Field label="Số điện thoại đặt hàng" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <Button title="Tra cứu" disabled={!code.trim() || !phone.trim()} onPress={() => nav.go({ name: 'order', code: code.trim(), phone: phone.trim() })} />
    </ScrollView>
  );
}

export function MyOrder({ code }: { code: string }) {
  const [o, setO] = useState<OrderView | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.myOrder(code).then(setO).catch((e) => setErr(msg(e))); }, [code]);
  if (err) return <View style={s.pad}><Text style={s.err}>{err}</Text></View>;
  if (!o) return <ActivityIndicator style={{ margin: 24 }} color={RED} />;
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <Text style={s.h1}>Đơn {o.code}</Text>
      <Text style={s.h2}>{o.status_label}</Text>
      {o.items.map((i, k) => <Text key={k}>{i.name} x{i.quantity} - {vnd(i.unit_price * i.quantity)}</Text>)}
      <Text style={s.price}>Tổng: {vnd(o.total)}</Text>
      <View style={s.card}>{o.events.map((e, k) => <Text key={k}>{new Date(e.created_at).toLocaleString('vi-VN')} - {e.label}</Text>)}</View>
    </ScrollView>
  );
}
