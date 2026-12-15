# Aislemark

[![CI](https://github.com/winsznx/aislemark/actions/workflows/ci.yml/badge.svg)](https://github.com/winsznx/aislemark/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-0E7A4D.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/winsznx/aislemark?color=FFD23F&label=APK)](https://github.com/winsznx/aislemark/releases/latest)
[![Demo video](https://img.shields.io/badge/demo-YouTube-C8322B.svg)](https://youtu.be/5qBVoFShF-I)

You're in a Lagos supermarket holding a can of Coke. The company that made it trades in New York, through brokers built for people who live in the US and Europe. Aislemark is an Android app for that moment. Scan the barcode, see the company behind the product and what its share costs right now, and buy $5 of a token that tracks it, from USDC, in one wallet signature.

- Live site and in-browser search: https://aislemark.vercel.app
- Demo video (2 min): https://youtu.be/5qBVoFShF-I
- Launch thread on X: https://x.com/winsznlabs/status/2132985392789946489
- Android APK: https://aislemark.vercel.app/aislemark.apk, also attached to the [latest release](https://github.com/winsznx/aislemark/releases/latest) with its SHA-256
- API: https://aislemark.vercel.app/api/health
- Source: https://github.com/winsznx/aislemark

| Scan | Who makes this | The share | Buy |
| --- | --- | --- | --- |
| ![Scan](docs/screenshots/scan.png) | ![Who makes this](docs/screenshots/who.png) | ![The share](docs/screenshots/share.png) | ![Buy](docs/screenshots/buy.png) |

Screenshots are from the release APK on an Android 16 emulator, 14 December 2026, with the US market closed. The emulator has no camera feed, so the scan screen shows an empty viewfinder.

## What it does

1. Scan. The camera reads EAN/UPC barcodes. You can also search by brand or company.
2. Who makes this. The barcode goes to Open Food Facts (then Open Beauty Facts and Open Products Facts) for the brand, and a table of 392 brands across 67 companies maps it to the owner. Brands owned by companies that aren't US-listed get a straight answer: "Nestlé isn't listed in the US, so there is no tokenized share on Solana." Privately owned brands say there is no share to buy.
3. The share. A yellow shelf tag shows the token's price per held token, in dollars and naira, and how far it sits above or below the real share. A 30-day chart, live prices every 20 seconds, and every Solana issuer of that stock side by side: xStocks, Ondo, Backpack Securities and Securitize, with liquidity, unique traders, the best route and each issuer's terms link.
4. Buy. Pick $1 to $100 (default $5). Aislemark quotes every issuer Jupiter can route to from USDC, picks the one with the smallest all-in cost, says why, and shows how many tokens you get at what price against the real share. Seeker Connect signs it over Mobile Wallet Adapter.
5. Receipt. Confirmed on Solana, USDC paid, tokens received, what you paid per token against the real share at that moment, and a Solscan link.
6. My aisle. Every product you bought into, as photo tiles with the change since you bought. Holdings come from the chain.
7. Market-open reminder. When the US market is closed the app says so, shows the 24/7 perpetual futures price as the reference, and offers a reminder at the next open (15:30 Lagos time in winter). The reminder is a real Android notification that opens the share screen.

You never own the share. The tokens track its price and are issued by third parties under their own terms. The app says this on the share and receipt screens and links each issuer's terms.

## Try it without signing up

- In a browser: https://aislemark.vercel.app. Search "coke", "pepsi" or "nike" and you get the live issuer table from the same API the app uses.
- On Android: install the APK and use it without a wallet. Scan, search, the share screen, quotes and the reminder all work with no wallet connected. The wallet is only asked for at "Buy".
- Barcodes to type in the app's search box if you have no product at hand: 5449000297280 (Coca-Cola), 6151100150226 (Pepsi), 10340006 (Mountain Dew), 5010162000164 (Malta Guinness, Diageo).

## How it fits together

```mermaid
flowchart LR
  subgraph Phone["Android app (Expo, React Native)"]
    Scan[Scan or search] --> Who[Who makes this]
    Who --> Share[The share]
    Share --> Buy[Buy]
    Buy --> Receipt[Receipt]
  end
  Wallet["Wallet app<br/>(Seeker Connect over MWA)"]
  subgraph Server["API (Bun + Hono, SQLite cache)"]
    Barcode[barcode and brand lookup]
    Pricing[pricing and premium]
    Swap[Jupiter swap builder]
    Chain[receipt and holdings reader]
  end
  OFF[Open Food Facts]
  CG[CoinGecko API<br/>GeckoTerminal fallback]
  JUP[Jupiter]
  SOL[Solana RPC]

  Phone -- "aislemark.vercel.app/api" --> Server
  Barcode --> OFF
  Pricing --> CG
  Swap --> JUP
  Chain --> SOL
  Buy -- "unsigned transaction" --> Wallet
  Wallet -- "signed and sent" --> SOL
```

The server never holds a key. It builds the swap for the user's address, the phone hands it to the wallet, and the wallet signs and sends it.

## How CoinGecko API is used

CoinGecko is the source for every price and number on the share screen. Without it the app can name a company and do nothing else.

| What the app shows | CoinGecko endpoint | Code |
| --- | --- | --- |
| Which companies have tokenized shares, their tickers and Solana mints for each issuer | `/rwas/{id}?tokens=true`, `/search` (rwas section) | [api/src/share.ts](api/src/share.ts), [api/src/app.ts](api/src/app.ts) |
| The real-share reference price, including while the US market is closed | `/derivatives?rwa_ids={id}` perpetual `index` across venues (median, outliers dropped) | [api/src/premium.ts](api/src/premium.ts) |
| Token price, liquidity, unique traders and top pool per issuer | `/onchain/networks/solana/tokens/multi/{mints}?include=top_pools` | [api/src/share.ts](api/src/share.ts) |
| 30-day chart | `/rwas/{id}/market_chart` with a paid key, else `/coins/{id}/market_chart` for the xStocks token | [api/src/share.ts](api/src/share.ts) |
| Naira prices | `/simple/price?ids=usd-coin,solana&vs_currencies=usd,ngn` | [api/src/share.ts](api/src/share.ts) |
| My aisle values (optional) | `/onchain/wallets/{address}/balances` behind `AISLE_USE_WALLET_BALANCES=1` | [api/src/aisle.ts](api/src/aisle.ts) |

The client in [api/src/coingecko.ts](api/src/coingecko.ts) caches every response in SQLite, serves stale data on errors, rate-limits per plan, backs off a whole endpoint family for 60 seconds after a 429, and knows which endpoints need a paid plan. Without a key it runs on the public API and sends onchain calls to GeckoTerminal, CoinGecko's own onchain API. "Data by CoinGecko API" is printed under every screen and panel that shows CoinGecko numbers.

Two things in CoinGecko's data the app corrects for:

- xStocks and Ondo mints use Token-2022's scaled UI amount (KOx is about 1.0265). Onchain prices and Jupiter amounts are per raw unit, so the app reads each mint's multiplier and converts, or every premium would read about 2.6% too high.
- Some perpetuals are tagged with the wrong company (KuCoin's crude oil perp carries `rwa_id: colgate-palmolive`). Venues more than 8% away from the tokenized price are dropped. If no venue agrees, the app shows a warning instead of a premium.

## How Solana is used

- Buying: Jupiter Swap API from USDC to the chosen issuer's token, built server-side for the user's address, signed and sent from the phone with Seeker Connect (`@solana-mobile/seeker-connect-react-native`) over Mobile Wallet Adapter. One signature per buy. [app/src/screens/BuyScreen.tsx](app/src/screens/BuyScreen.tsx), [api/src/jupiter.ts](api/src/jupiter.ts)
- Receipt: the API reads the confirmed transaction and computes the owner's USDC and token changes, with the mint's multiplier. [api/src/solana.ts](api/src/solana.ts)
- My aisle: token balances across both token programs. [api/src/aisle.ts](api/src/aisle.ts)
- Wallet check: a devnet memo transaction built with `@solana/kit` and signed through MWA, to test the wallet before any money moves. It checks the wallet's devnet balance first and waits for confirmation before saying it worked. [app/src/lib/wallet.ts](app/src/lib/wallet.ts)
- App identity: the API serves `/.well-known/assetlinks.json` with the release key's fingerprint, so MWA wallets can verify that the APK belongs to aislemark.vercel.app. [api/src/assetlinks.json](api/src/assetlinks.json)

The app holds no keys and takes no fee.

## Judging criteria

| Criterion | Where it is in the code |
| --- | --- |
| Useful for a specific user: a shopper in Nigeria with no easy way into US shares | Scan to buy in four screens. Naira beside every dollar price. Plain answers for brands with no US share. [app/src/screens/](app/src/screens/), [data/brands.json](data/brands.json) |
| CoinGecko doing real work | The reference price, issuer comparison, chart, naira rate and onchain liquidity all come from CoinGecko. [api/src/share.ts](api/src/share.ts), [api/src/premium.ts](api/src/premium.ts) |
| End-to-end execution | Barcode to company to quote to signed swap to receipt to holdings, on mainnet. The first real buy is still pending (see Status). [api/src/app.ts](api/src/app.ts) |
| Meaningful Solana integration | Jupiter routing across issuers, MWA signing, receipts and balances read from chain, Token-2022 multipliers. [api/src/jupiter.ts](api/src/jupiter.ts), [api/src/solana.ts](api/src/solana.ts) |
| Seeker track: only makes sense on a phone | Camera in the aisle, wallet on the phone, a notification at the market open. [app/src/screens/ScanScreen.tsx](app/src/screens/ScanScreen.tsx), [app/src/lib/notify.ts](app/src/lib/notify.ts) |
| Design | Shelf-tag visual language: yellow price tag, green aisle, red markup. [app/src/theme.ts](app/src/theme.ts) |

## Barcode hit rate

50 of the most-scanned products that Open Food Facts lists as sold in Nigeria, run through `GET /barcode/{code}` on 14 December 2026. Full table in [docs/barcode-hit-rate.md](docs/barcode-hit-rate.md).

- 9 of 50: company found and has a tokenized US share (Coca-Cola, Pepsi, Sprite, Mountain Dew, Malta Guinness via Diageo)
- 13 of 50: company found, not US-listed or private (Nestlé, FrieslandCampina, Indofood, Flour Mills of Nigeria, UAC)
- 28 of 50: brand unknown, 11 of them because Open Food Facts has no name or brand for the barcode

The list comes from Open Food Facts, so every barcode is in its database. A random Lagos shelf will do worse, since local products are thin there. When a barcode misses, the app offers the search box.

## Limits

- Only 9 of 50 Nigerian products lead to a buyable share. Global brands work, local brands mostly don't.
- Ondo tokens can't be bought through Jupiter today (`TOKEN_NOT_TRADABLE`). They're listed with their terms and marked as not buyable here.
- Four of the 30 stocks checked have no perpetual on CoinGecko (Unilever, Hershey, General Mills, Kenvue). The app falls back to Ondo's token price, then the average across issuers, and labels which it used.
- Single-venue perps can be frozen or off while the market is closed. The app says which venues it used.
- Without a CoinGecko key the API runs on the public tier: about 5 calls a minute, cached. With a Demo key it gets 28.
- xStocks and Ondo exclude US persons, and neither lists Nigeria as restricted. Each issuer's terms decide who may hold and redeem. Redemption needs KYC with the issuer.
- The NYSE calendar is built in for 2026 and 2027.
- Android only.

## Run it yourself

API (Bun 1.4+):

```sh
cd api
cp ../.env.example .env   # add a CoinGecko key if you have one
bun install
bun src/server.ts         # http://localhost:8801/health
```

App (Expo SDK 58, JDK 21, Android SDK):

```sh
cd app
bun install
bunx expo run:android            # debug build on a device or emulator
../scripts/build-apk.sh          # signed release APK at dist/aislemark.apk
```

`scripts/build-apk.sh` reads signing details from `~/.aislemark-release/signing.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`). Without it the release build is signed with the debug key. The app talks to `extra.apiBaseUrl` in [app/app.json](app/app.json).

Environment variables are listed in [.env.example](.env.example).

### Tests

```sh
(cd api && bun run typecheck && bun test)   # premium maths, perp index reference, NYSE calendar, brand table
(cd app && bun run typecheck && bun test)   # formatters, typed-barcode detection, issuer row text
```

CI runs both on every push to `master` and on pull requests.

## Layout

```
api/        Hono on Bun: CoinGecko client, barcode lookup, pricing, Jupiter, receipts. SQLite cache and scan log.
  test/     bun tests for pricing, the NYSE calendar and the brand table.
app/        Expo React Native app for Android.
  src/lib/  API client, wallet (Seeker Connect), reminders, storage, formatters.
  test/     bun tests for the pure app logic.
shared/     NYSE calendar used by both.
data/       Brand-to-company table, with a source URL per company.
web/        Landing page on Vercel, proxies /api to the backend.
scripts/    APK build and API deploy.
docs/       Barcode hit rate, screenshots.
.github/    CI: typecheck and tests for api and app.
```

## Status

As of 14 December 2026.

Working and tested:

- The API is live at https://aislemark.vercel.app/api, on a small VPS behind a Vercel rewrite. It runs on the keyless CoinGecko tier, so there are no keys yet. 30 tests pass (19 in the API, 11 in the app).
- The release APK (33.3 MB, signed with the project's release key) installs and runs on an Android 16 emulator. Scan, typed barcode lookup, brand search, Who makes this (US-listed, not US-listed, private and unknown brands), The share, Buy quotes, the no-USDC state and My aisle all work against live data.
- The market-open reminder was scheduled as an exact alarm for 15:30 Lagos. It fired at 15:30:00 when the emulator clock was moved forward, and tapping it opened the KO share screen.
- Mobile Wallet Adapter on the emulator with Solana Mobile's Fake Wallet: the wallet verifies the app against assetlinks.json ("Verification successful"), and connect, authorize and sign all work on devnet and mainnet.

Not done yet:

- The devnet memo hasn't landed on chain. The fake wallet's devnet account has no SOL, the devnet RPC faucet is closed, and faucet.solana.com needs a browser sign-in. The app catches this before signing and shows the wallet address with a faucet link.
- No real purchase yet, so the Receipt screen and a bought My aisle tile haven't been seen with a real transaction. The first mainnet buy waits for the owner to agree the amounts.
- The camera hasn't scanned a real product. The emulator has no camera feed. The scanner is expo-camera with ML Kit, set to EAN-13, EAN-8, UPC-A and UPC-E.
- No tests on a physical phone or with outside testers yet.

## Security

The app and the API never see a private key. Swaps are built for the connected address and signed in the user's own wallet. To report a problem, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Data by CoinGecko API. Product data from Open Food Facts (ODbL). Swaps by Jupiter.
