import { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Note, Screen } from '../components/ui';
import { type DevnetProof, readDevnetProof, saveDevnetProof } from '../lib/storage';
import { devnetMemoCheck, describeWalletError } from '../lib/wallet';
import { COLORS, FONTS, SPACE } from '../theme';

type Phase = { kind: 'idle' } | { kind: 'signing' } | { kind: 'done'; proof: DevnetProof } | { kind: 'error'; message: string };

/** Proves the wallet signs: one memo transaction on devnet, free, before any real purchase. */
export function WalletCheckScreen() {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [previous, setPrevious] = useState<DevnetProof | null>(null);

  useEffect(() => {
    readDevnetProof().then(setPrevious, () => setPrevious(null));
  }, []);

  const run = async () => {
    setPhase({ kind: 'signing' });
    try {
      const result = await devnetMemoCheck();
      const proof = { account: result.account, signature: result.signature, at: new Date().toISOString() };
      await saveDevnetProof(proof);
      setPrevious(proof);
      setPhase({ kind: 'done', proof });
    } catch (error) {
      setPhase({ kind: 'error', message: describeWalletError(error) });
    }
  };

  const shown = phase.kind === 'done' ? phase.proof : previous;

  return (
    <Screen title="Test your wallet">
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.lead}>
          Sign one free memo transaction on Solana devnet. It proves your wallet and Aislemark talk to each other before you spend
          real USDC.
        </Text>
        <Note>Your wallet needs a little devnet SOL for the fee. Get it free at faucet.solana.com with your wallet address.</Note>
        <Button label="Sign a devnet memo" onPress={run} busy={phase.kind === 'signing'} style={{ marginTop: SPACE.l }} />
        {phase.kind === 'error' ? (
          <View style={{ marginTop: SPACE.l }}>
            <Note tone="warn">{phase.message}</Note>
          </View>
        ) : null}
        {shown ? (
          <View style={styles.proof}>
            <Text style={styles.proofTitle}>{phase.kind === 'done' ? 'Signed and confirmed on devnet' : 'Last devnet check'}</Text>
            <Text style={styles.label}>Wallet</Text>
            <Text style={styles.mono} selectable>
              {shown.account}
            </Text>
            <Text style={styles.label}>Signature</Text>
            <Text style={styles.mono} selectable>
              {shown.signature}
            </Text>
            <Button
              label="Open on Solscan (devnet)"
              kind="secondary"
              onPress={() => Linking.openURL(`https://solscan.io/tx/${shown.signature}?cluster=devnet`)}
              style={{ marginTop: SPACE.l }}
            />
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.l, paddingBottom: SPACE.xxl },
  lead: { fontFamily: FONTS.body, fontSize: 17, lineHeight: 25, color: COLORS.ink, marginBottom: SPACE.l },
  proof: { marginTop: SPACE.xl, backgroundColor: COLORS.paper, padding: SPACE.l, borderRadius: 6 },
  proofTitle: { fontFamily: FONTS.tag, fontSize: 22, color: COLORS.aisle, marginBottom: SPACE.s },
  label: { fontFamily: FONTS.bodySemi, fontSize: 13, color: COLORS.inkSoft, marginTop: SPACE.m },
  mono: { fontFamily: FONTS.mono, fontSize: 13, color: COLORS.ink, marginTop: 2 },
});
