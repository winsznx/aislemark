import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { reminderFrom } from './src/lib/notify';
import { NavProvider, useNav } from './src/nav';
import { AisleScreen } from './src/screens/AisleScreen';
import { BuyScreen } from './src/screens/BuyScreen';
import { ReceiptScreen } from './src/screens/ReceiptScreen';
import { ScanScreen } from './src/screens/ScanScreen';
import { ShareScreen } from './src/screens/ShareScreen';
import { WalletCheckScreen } from './src/screens/WalletCheckScreen';
import { WhoScreen } from './src/screens/WhoScreen';

/** Opens the share screen when the market-open reminder is tapped, including on a cold start. */
function useOpenReminder() {
  const nav = useNav();
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const reminder = reminderFrom(last ?? null);
    if (!reminder) return;
    nav.reset({ name: 'scan' });
    nav.push({ name: 'share', rwaId: reminder.rwaId, itemId: reminder.itemId });
    Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
  }, [last, nav.reset, nav.push]);
}

function Router() {
  const { route } = useNav();
  useOpenReminder();
  switch (route.name) {
    case 'scan':
      return <ScanScreen />;
    case 'who':
      return <WhoScreen key={`${route.barcode}:${route.query}`} barcode={route.barcode} query={route.query} />;
    case 'share':
      return <ShareScreen key={route.rwaId} rwaId={route.rwaId} itemId={route.itemId} />;
    case 'buy':
      return <BuyScreen rwaId={route.rwaId} itemId={route.itemId} mint={route.mint} symbol={route.symbol} />;
    case 'receipt':
      return <ReceiptScreen {...route} />;
    case 'aisle':
      return <AisleScreen />;
    case 'wallet-check':
      return <WalletCheckScreen />;
  }
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <NavProvider initial={{ name: 'scan' }}>
        <Router />
      </NavProvider>
    </SafeAreaProvider>
  );
}
