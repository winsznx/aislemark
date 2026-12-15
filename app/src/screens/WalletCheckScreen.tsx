import { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Note, Screen } from '../components/ui';
import { formatSol } from '../lib/format';
import { type DevnetProof, readDevnetProof, saveDevnetProof } from '../lib/storage';
import { connectDevnet, DEVNET_MIN_LAMPORTS, devnetLamports, describeWalletError, leaveDevnet, sendDevnetMemo } from '../lib/wallet';
import { COLORS, FONTS, SPACE } from '../theme';

const FAUCET_URL = 'https://faucet.solana.com';

type Phase =
  | { kind: 'idle' }
  | { kind: 'connecting' }
  | { kind: 'unfunded'; account: string; lamports: bigint; checking: boolean }
  | { kind: 'signing'; account: string }
  | { kind: 'done'; proof: DevnetProof }
  | { kind: 'error'; message: string };

function leaveDevnetQuietly(): void {
  leaveDevnet().catch((error: unknown) => console.warn('Could not drop the devnet authorization', error));
}

/** Proves the wallet signs: one memo transaction on devnet, free, before any real purchase. */
export function WalletCheckScreen() {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [previous, setPrevious] = useState<DevnetProof | null>(null);

  useEffect(() => {
    readDevnetProof().then(setPrevious, () => setPrevious(null));
  }, []);

  const fail = (error: unknown) => {
    setPhase({ kind: 'error', message: describeWalletError(error) });
    leaveDevnetQuietly();
  };

  const sign = async (account: string) => {
    setPhase({ kind: 'signing', account });
    try {
      const result = await sendDevnetMemo(account);
      const proof = { account: result.account, signature: result.signature, at: new Date().toISOString() };
      await saveDevnetProof(proof);
      setPrevious(proof);
      setPhase({ kind: 'done', proof });
    } catch (error) {
      fail(error);
    }
  };

  const start = async () => {
    setPhase({ kind: 'connecting' });
    try {
      const { account, lamports } = await connectDevnet();
      if (lamports < DEVNET_MIN_LAMPORTS) {
        setPhase({ kind: 'unfunded', account, lamports, checking: false });
        return;
      }
      await sign(account);
    } catch (error) {
      fail(error);
    }
  };

  const recheck = async (account: string) => {
    setPhase((p) => (p.kind === 'unfunded' ? { ...p, checking: true } : p));
    try {
      const lamports = await devnetLamports(account);
      if (lamports < DEVNET_MIN_LAMPORTS) {
        setPhase({ kind: 'unfunded', account, lamports, checking: false });
        return;
      }
      await sign(account);
    } catch (error) {
      fail(error);
    }
  };

  const cancel = () => {
    setPhase({ kind: 'idle' });
    leaveDevnetQuietly();
  };

  const busy = phase.kind === 'connecting' || phase.kind === 'signing';
  const shown = phase.kind === 'done' ? phase.proof : previous;

  return (
    <Screen title="Test your wallet">
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.lead}>
          Sign one free memo transaction on Solana devnet. It proves your wallet and Aislemark talk to each other before you spend
          real USDC.
        </Text>
        {phase.kind === 'unfunded' ? (
          <View>
            <Note tone="warn">
              This wallet has {formatSol(phase.lamports)} on devnet. The memo needs about 0.000005 SOL for the fee. Paste the
              address below into the faucet, then check again.
            </Note>
            <Text style={styles.label}>Wallet</Text>
            <Text style={styles.mono} selectable>
              {phase.account}
            </Text>
            <Button label="Open faucet.solana.com" kind="secondary" onPress={() => Linking.openURL(FAUCET_URL)} style={{ marginTop: SPACE.l }} />
            <Button
              label="I've added devnet SOL, sign now"
              onPress={() => recheck(phase.account)}
              busy={phase.checking}
              style={{ marginTop: SPACE.m }}
            />
            <Button label="Cancel" kind="quiet" onPress={cancel} style={{ marginTop: SPACE.s }} />
          </View>
        ) : (
          <>
            <Note>Your wallet needs a little devnet SOL for the fee. Aislemark checks it before asking you to sign.</Note>
            <Button
              label={phase.kind === 'signing' ? 'Waiting for devnet' : 'Sign a devnet memo'}
              onPress={start}
              busy={busy}
              style={{ marginTop: SPACE.l }}
            />
          </>
        )}
        {phase.kind === 'error' ? (
          <View style={{ marginTop: SPACE.l }}>
            <Note tone="warn">{phase.message}</Note>
          </View>
        ) : null}
        {shown && phase.kind !== 'unfunded' ? (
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
