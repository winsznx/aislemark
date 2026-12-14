export interface IssuerTerms {
  name: string;
  termsUrl: string;
  /** One plain line on who may hold it, from the issuer's own terms. */
  eligibility: string;
}

/** Keyed by CoinGecko issuer id, with a name fallback for ids CoinGecko renames. */
const ISSUERS: Record<string, IssuerTerms> = {
  'xstocks-ecosystem': {
    name: 'xStocks (Backed Assets JE)',
    termsUrl: 'https://assets.backed.fi/terms-of-service',
    eligibility: 'Not for US persons or sanctioned and FATF call-for-action jurisdictions. A debt claim that tracks the share, with no shareholder rights.',
  },
  'ondo-tokenized-assets': {
    name: 'Ondo Global Markets',
    termsUrl: 'https://docs.ondo.finance/ondo-global-markets/eligibility',
    eligibility: 'Not for US persons or residents of the countries Ondo lists. A note that tracks the share, with no shareholder rights.',
  },
  'backpack-securities-ecosystem': {
    name: 'Backpack Securities',
    termsUrl: 'https://support.backpack.exchange/backpack-securities/tokenized-securities',
    eligibility: 'Read the issuer terms for who may hold it. A token that tracks the share, not the share itself.',
  },
  'securitize-ecosystem': {
    name: 'Securitize',
    termsUrl: 'https://securitize.io/',
    eligibility: 'Read the issuer terms for who may hold it. A token that tracks the share, not the share itself.',
  },
};

const BY_NAME: Record<string, string> = {
  xstocks: 'xstocks-ecosystem',
  'ondo finance': 'ondo-tokenized-assets',
  'backpack securities': 'backpack-securities-ecosystem',
  securitize: 'securitize-ecosystem',
};

export function issuerTerms(issuerId: string, issuerName: string): IssuerTerms {
  const id = ISSUERS[issuerId] ? issuerId : BY_NAME[issuerName.toLowerCase()];
  return (
    (id ? ISSUERS[id] : undefined) ?? {
      name: issuerName,
      termsUrl: '',
      eligibility: 'Read the issuer terms for who may hold it. A token that tracks the share, not the share itself.',
    }
  );
}
