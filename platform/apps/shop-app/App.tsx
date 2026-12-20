import { useCallback, useState } from 'react';
import { Pressable, SafeAreaView, StatusBar, Text, View } from 'react-native';
import { Account } from './src/account-screens';
import { AuthProvider } from './src/auth';
import { CartProvider, useCart } from './src/cart';
import { Cart, Checkout, Detail, Home, MyOrder, OrderScreen, Track, type Route } from './src/screens';
import { RED, s } from './src/ui';

function Shell() {
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }]);
  const { count } = useCart();
  const go = useCallback((r: Route) => setStack((st) => [...st, r]), []);
  const back = useCallback(() => setStack((st) => (st.length > 1 ? st.slice(0, -1) : st)), []);
  const reset = useCallback((r: Route) => setStack([{ name: 'home' }, r]), []);
  const route = stack[stack.length - 1]!;
  const nav = { go, back, reset };
  return (
    <SafeAreaView style={s.screen}>
      <StatusBar barStyle="light-content" />
      <View style={{ backgroundColor: RED, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {stack.length > 1 ? <Pressable onPress={back} accessibilityLabel="Quay lại"><Text style={{ color: '#fff', fontSize: 16 }}>‹ Quay lại</Text></Pressable> : <Text style={{ color: '#fff', fontWeight: '700', fontSize: 18 }}>Toyoko Quang Phú</Text>}
        <View style={{ flexDirection: 'row', gap: 16 }}>
          <Pressable onPress={() => go({ name: 'account' })}><Text style={{ color: '#fff' }}>Tài khoản</Text></Pressable>
          <Pressable onPress={() => go({ name: 'track' })}><Text style={{ color: '#fff' }}>Tra đơn</Text></Pressable>
          <Pressable onPress={() => go({ name: 'cart' })}><Text style={{ color: '#fff', fontWeight: '700' }}>Giỏ ({count})</Text></Pressable>
        </View>
      </View>
      {route.name === 'home' && <Home nav={nav} />}
      {route.name === 'detail' && <Detail slug={route.slug} nav={nav} />}
      {route.name === 'cart' && <Cart nav={nav} />}
      {route.name === 'checkout' && <Checkout nav={nav} />}
      {route.name === 'order' && <OrderScreen code={route.code} phone={route.phone} nav={nav} />}
      {route.name === 'track' && <Track nav={nav} />}
      {route.name === 'account' && <Account nav={nav} />}
      {route.name === 'myorder' && <MyOrder code={route.code} />}
    </SafeAreaView>
  );
}

export default function App() {
  return <AuthProvider><CartProvider><Shell /></CartProvider></AuthProvider>;
}
