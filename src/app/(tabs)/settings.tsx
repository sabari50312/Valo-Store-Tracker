import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { ReactNode } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, Header } from '@/components/ui';
import { SavedAccount } from '@/lib/accounts';
import { useStore } from '@/lib/store-context';
import { colors, fonts } from '@/lib/theme';

const WEB = Platform.OS === 'web';

export default function SettingsScreen() {
  const { accounts, activePuuid, openLogin, addAccount, switchAccount, signOut } = useStore();

  const confirmRemove = (acc: SavedAccount) => {
    const label = acc.riotId ?? 'this account';
    // react-native-web's Alert is a no-op, so the browser uses its own dialog.
    if (WEB) {
      if (window.confirm(`Remove ${label}? Your wishlist stays in this browser.`)) signOut(acc.puuid);
      return;
    }
    Alert.alert(`Remove ${label}?`, 'Your wishlist stays on this phone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => signOut(acc.puuid) },
    ]);
  };

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.scroll}>
      <Header title="Settings" />
      <View style={styles.body}>
        <Card title="Accounts">
          {accounts.length === 0 ? (
            <>
              <Text style={styles.text}>Not signed in</Text>
              <Button label="Sign in with Riot" onPress={openLogin} />
            </>
          ) : (
            <>
              <View style={styles.accountList}>
                {accounts.map(acc => {
                  const active = acc.puuid === activePuuid;
                  return (
                    <View key={acc.puuid} style={[styles.accountRow, active && styles.accountRowActive]}>
                      <Pressable onPress={() => switchAccount(acc.puuid)} style={styles.accountTap}>
                        <Ionicons
                          name={active ? 'checkmark-circle' : 'person-circle-outline'}
                          size={20}
                          color={active ? colors.red : colors.muted}
                        />
                        <Text style={[styles.accountName, active && styles.accountNameActive]} numberOfLines={1}>
                          {acc.riotId ?? 'Riot Account'}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => confirmRemove(acc)}
                        hitSlop={10}
                        accessibilityLabel={`Remove ${acc.riotId ?? 'account'}`}
                      >
                        <Ionicons name="trash-outline" size={18} color={colors.muted} />
                      </Pressable>
                    </View>
                  );
                })}
              </View>
              <Button label="Add account" variant="ghost" onPress={addAccount} />
            </>
          )}
        </Card>

        <Card title="Privacy">
          <Line icon="lock-closed-outline" text="You sign in on Riot's own login page. Val Store never sees or stores your password." />
          <Line
            icon={WEB ? 'browsers-outline' : 'phone-portrait-outline'}
            text={`Your session, wishlist and settings stay ${WEB ? 'in this browser' : 'on this phone'}. There are no Val Store servers, accounts or analytics.`}
          />
          <Line icon="eye-off-outline" text="Val Store only reads your store and wallet. It never buys, spends or changes anything." />
          <Line icon="globe-outline" text="It talks to Riot for your store, and to valorant-api.com for skin names, images and videos." />
        </Card>

        <Card title="About">
          <Text style={styles.text}>Version {Constants.expoConfig?.version ?? '–'}</Text>
          <Text style={styles.muted}>
            {"Val Store is a fan-made app. It isn't affiliated with or endorsed by Riot Games. " +
              'VALORANT and Riot Games are trademarks of Riot Games, Inc.'}
          </Text>
        </Card>
      </View>
    </ScrollView>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title.toUpperCase()}</Text>
      {children}
    </View>
  );
}

function Line({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={styles.line}>
      <Ionicons name={icon} size={18} color={colors.muted} />
      <Text style={[styles.text, styles.flex]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { paddingBottom: 32 },
  body: { paddingHorizontal: 16, paddingTop: 12, gap: 12 },
  card: { backgroundColor: colors.surface, borderRadius: 12, padding: 16, gap: 12 },
  cardTitle: { fontFamily: fonts.displayMedium, color: colors.text, fontSize: 16, letterSpacing: 1.5 },
  line: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  text: { fontFamily: fonts.body, color: colors.text, fontSize: 13, lineHeight: 19 },
  muted: { fontFamily: fonts.body, color: colors.muted, fontSize: 12, lineHeight: 18 },
  accountList: { gap: 8 },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: colors.bg,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  accountRowActive: { borderWidth: 1, borderColor: colors.red + '55' },
  accountTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  accountName: { flex: 1, fontFamily: fonts.bodyMedium, color: colors.muted, fontSize: 13 },
  accountNameActive: { color: colors.text, fontFamily: fonts.bodyBold },
});
