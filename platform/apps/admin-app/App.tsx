import { useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, StatusBar, Text, View } from 'react-native';
import { SessionProvider, useSession } from './src/session';
import { Login, OrderScreen, Orders, Refunds, Stock } from './src/screens';
import { RED, s } from './src/ui';

type Tab = 'orders' | 'refunds' | 'stock';

function Shell() {
  const { staff, ready, signOut, can } = useSession();
  const [tab, setTab] = useState<Tab>('orders');
  const [code, setCode] = useState<string | null>(null);
  if (!ready) return <ActivityIndicator style={{ marginTop: 80 }} color={RED} />;
  return (
    <SafeAreaView style={s.screen}>
      <StatusBar barStyle="light-content" />
      <View style={{ backgroundColor: RED, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        {code ? <Pressable onPress={() => setCode(null)}><Text style={{ color: '#fff', fontSize: 16 }}>‹ Danh sách đơn</Text></Pressable> : <Text style={{ color: '#fff', fontWeight: '700', fontSize: 18 }}>Toyoko Quản lý</Text>}
        {staff ? <Pressable onPress={signOut}><Text style={{ color: '#fff' }}>Đăng xuất</Text></Pressable> : null}
      </View>
      {!staff ? <Login /> : code ? <OrderScreen code={code} /> : (
        <>
          <View style={{ flex: 1 }}>{tab === 'orders' ? <Orders open={setCode} /> : tab === 'refunds' ? <Refunds /> : <Stock />}</View>
          <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: '#e5e5e5' }}>
            {([['orders', 'Đơn hàng', 'orders.read'], ['refunds', 'Hoàn tiền', 'orders.read'], ['stock', 'Tồn kho', 'inventory.read']] as const).filter(([, , p]) => can(p)).map(([k, label]) => (
              <Pressable key={k} onPress={() => setTab(k)} style={{ flex: 1, padding: 14, alignItems: 'center' }}><Text style={{ color: tab === k ? RED : '#444', fontWeight: tab === k ? '700' : '400' }}>{label}</Text></Pressable>
            ))}
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

export default function App() { return <SessionProvider><Shell /></SessionProvider>; }
