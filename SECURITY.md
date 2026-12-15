# Security

Aislemark never holds user funds or keys. The API builds an unsigned Jupiter swap for the address the wallet shares, and the user's own wallet signs and sends it through Mobile Wallet Adapter.

## Reporting a problem

Please report a vulnerability privately through [GitHub security advisories](https://github.com/winsznx/aislemark/security/advisories/new) rather than a public issue. Include what you found, how to reproduce it, and what it affects. You'll get a reply within a few days.

Most useful to hear about:

- anything that could make the app ask a wallet to sign a transaction other than the swap or devnet memo the user asked for
- a wrong price, premium or token amount shown before signing
- the API leaking request data, or being usable to make CoinGecko, Jupiter or Solana RPC calls for others

## Scope

The live site (aislemark.vercel.app), its `/api`, the Android app in this repository and the release APK. Issuer tokens, Jupiter, CoinGecko and the wallets are third-party systems with their own disclosure programs.
