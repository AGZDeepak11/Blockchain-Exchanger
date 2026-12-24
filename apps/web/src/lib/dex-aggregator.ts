export interface DexChain {
  id: number;
  name: string;
  shortName: string;
  nativeSymbol: string;
  avgGasUsd: number;
  paraswapSupported: boolean;
}

export interface DexToken {
  symbol: string;
  name: string;
  decimals: number;
  addressByChain: Partial<Record<number, string>>;
  binanceSymbol?: string;
}

export interface DexRouteQuote {
  id: string;
  provider: 'PARASWAP' | 'UNISWAP_V3_REF' | 'ONEINCH_ADAPTER' | 'ZEROX_ADAPTER';
  label: string;
  sourceStatus: 'LIVE_API_QUOTE' | 'REFERENCE_PREVIEW';
  outputAmount: number;
  minReceived: number;
  priceImpactPct: number;
  estimatedGasUsd: number;
  netValueUsd: number;
  routePath: string[];
  expiresAt: number;
  executable: boolean;
}

export const DEX_CHAINS: DexChain[] = [
  { id: 1, name: 'Ethereum', shortName: 'ETH', nativeSymbol: 'ETH', avgGasUsd: 4.5, paraswapSupported: true },
  { id: 42161, name: 'Arbitrum One', shortName: 'ARB', nativeSymbol: 'ETH', avgGasUsd: 0.08, paraswapSupported: true },
  { id: 8453, name: 'Base', shortName: 'BASE', nativeSymbol: 'ETH', avgGasUsd: 0.03, paraswapSupported: true },
  { id: 10, name: 'Optimism', shortName: 'OP', nativeSymbol: 'ETH', avgGasUsd: 0.05, paraswapSupported: true },
  { id: 137, name: 'Polygon', shortName: 'POL', nativeSymbol: 'POL', avgGasUsd: 0.02, paraswapSupported: true },
  { id: 56, name: 'BNB Chain', shortName: 'BSC', nativeSymbol: 'BNB', avgGasUsd: 0.12, paraswapSupported: true },
];

export const DEX_TOKENS: DexToken[] = [
  {
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: 6,
    addressByChain: {
      1: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
      42161: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9',
      10: '0x94b008aA00579c1307B0EF2c499aD98a8ce58e58',
      137: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F',
      56: '0x55d398326f99059fF775485246999027B3197955',
    },
  },
  {
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
    addressByChain: {
      1: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
      42161: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
      8453: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      10: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
      137: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
      56: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
    },
  },
  {
    symbol: 'ETH',
    name: 'Ether',
    decimals: 18,
    binanceSymbol: 'ETHUSDT',
    addressByChain: {
      1: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
      42161: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
      8453: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
      10: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
    },
  },
  {
    symbol: 'WBTC',
    name: 'Wrapped Bitcoin',
    decimals: 8,
    binanceSymbol: 'BTCUSDT',
    addressByChain: {
      1: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599',
      42161: '0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f',
      10: '0x68f180fcCe6836688e9084f035309E29Bf0A2095',
      137: '0x1BFD67037B42Cf73acF2047067bd4F2C47D9BfD6',
    },
  },
  {
    symbol: 'BNB',
    name: 'BNB',
    decimals: 18,
    binanceSymbol: 'BNBUSDT',
    addressByChain: {
      56: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
      1: '0xB8c77482e45F1F44dE1745F52C74426C631bDD52',
    },
  },
  {
    symbol: 'SOL',
    name: 'Wrapped SOL',
    decimals: 9,
    binanceSymbol: 'SOLUSDT',
    addressByChain: {
      1: '0xD31a59c85aE9D8edEFeC411D448f90841571b89c',
      56: '0x570A5D26f7765Ecb712C0924E4De545B89fD43dF',
    },
  },
];

function toBaseUnits(amount: number, decimals: number): string {
  const scaled = Math.floor(amount * 10 ** Math.min(decimals, 6));
  const extraZeros = Math.max(0, decimals - 6);
  return `${scaled}${'0'.repeat(extraZeros)}`;
}

function fromBaseUnits(raw: string, decimals: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return n / 10 ** decimals;
}

export async function fetchTokenUsdPrice(token: DexToken): Promise<number | null> {
  if (token.symbol === 'USDT' || token.symbol === 'USDC') return 1;
  if (!token.binanceSymbol) return null;
  try {
    const res = await fetch(`https://data-api.binance.vision/api/v3/ticker/price?symbol=${token.binanceSymbol}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { price?: string };
    const p = Number(data.price);
    return Number.isFinite(p) && p > 0 ? p : null;
  } catch {
    return null;
  }
}

export async function fetchDexQuotes(params: {
  chain: DexChain;
  fromToken: DexToken;
  toToken: DexToken;
  amount: number;
  slippagePct: number;
}): Promise<{
  routes: DexRouteQuote[];
  fromPriceUsd: number | null;
  toPriceUsd: number | null;
  quoteSource: string;
}> {
  const { chain, fromToken, toToken, amount, slippagePct } = params;
  const routes: DexRouteQuote[] = [];
  const expiresAt = Date.now() + 30_000;

  const [fromPriceUsd, toPriceUsd] = await Promise.all([
    fetchTokenUsdPrice(fromToken),
    fetchTokenUsdPrice(toToken),
  ]);

  if (!amount || amount <= 0 || fromToken.symbol === toToken.symbol) {
    return { routes: [], fromPriceUsd, toPriceUsd, quoteSource: 'Awaiting input' };
  }

  // 1. Attempt real ParaSwap v5 public API quote (zero key, CORS-friendly)
  const srcAddr = fromToken.addressByChain[chain.id];
  const destAddr = toToken.addressByChain[chain.id];
  if (chain.paraswapSupported && srcAddr && destAddr) {
    try {
      const amountWei = toBaseUnits(amount, fromToken.decimals);
      const url = `https://apiv5.paraswap.io/prices/?srcToken=${srcAddr}&destToken=${destAddr}&amount=${amountWei}&srcDecimals=${fromToken.decimals}&destDecimals=${toToken.decimals}&side=SELL&network=${chain.id}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timer));
      if (res.ok) {
        const payload = (await res.json()) as {
          priceRoute?: {
            destAmount: string;
            gasCostUSD?: string;
            srcUSD?: string;
            destUSD?: string;
            bestRoute?: Array<{ swaps?: Array<{ swapExchanges?: Array<{ exchange: string }> }> }>;
          };
        };
        const pr = payload.priceRoute;
        if (pr?.destAmount) {
          const out = fromBaseUnits(pr.destAmount, toToken.decimals);
          const srcUsd = Number(pr.srcUSD ?? 0) || (fromPriceUsd ? amount * fromPriceUsd : 0);
          const destUsd = Number(pr.destUSD ?? 0) || (toPriceUsd ? out * toPriceUsd : 0);
          const gasUsd = Number(pr.gasCostUSD ?? chain.avgGasUsd) || chain.avgGasUsd;
          const impact = srcUsd > 0 && destUsd > 0 ? Math.max(0, ((srcUsd - destUsd) / srcUsd) * 100) : 0.1;
          const venues =
            pr.bestRoute
              ?.flatMap((r) => r.swaps ?? [])
              .flatMap((s) => s.swapExchanges ?? [])
              .map((e) => e.exchange)
              .slice(0, 3) ?? [];

          routes.push({
            id: 'paraswap-live',
            provider: 'PARASWAP',
            label: 'ParaSwap Aggregator',
            sourceStatus: 'LIVE_API_QUOTE',
            outputAmount: out,
            minReceived: out * (1 - slippagePct / 100),
            priceImpactPct: impact,
            estimatedGasUsd: gasUsd,
            netValueUsd: Math.max(0, destUsd - gasUsd),
            routePath: venues.length > 0 ? [fromToken.symbol, ...venues, toToken.symbol] : [fromToken.symbol, 'ParaSwap', toToken.symbol],
            expiresAt,
            executable: false,
          });
        }
      }
    } catch {
      // Fall back to reference comparison only
    }
  }

  // 2. Transparent Reference Spot Estimates using live Binance Vision pricing (clearly marked PREVIEW)
  if (fromPriceUsd && toPriceUsd) {
    const grossOut = (amount * fromPriceUsd) / toPriceUsd;
    const refs: Array<{
      id: string;
      provider: DexRouteQuote['provider'];
      label: string;
      feePct: number;
      gasMult: number;
      path: string[];
    }> = [
      {
        id: 'uniswap-ref',
        provider: 'UNISWAP_V3_REF',
        label: 'Uniswap v3 (Ref)',
        feePct: 0.0005,
        gasMult: 1.0,
        path: [fromToken.symbol, '0.05% Pool', toToken.symbol],
      },
      {
        id: 'oneinch-adapter',
        provider: 'ONEINCH_ADAPTER',
        label: '1inch Adapter (Ref)',
        feePct: 0.0012,
        gasMult: 1.15,
        path: [fromToken.symbol, 'Split Route', toToken.symbol],
      },
      {
        id: 'zerox-adapter',
        provider: 'ZEROX_ADAPTER',
        label: '0x Adapter (Ref)',
        feePct: 0.0015,
        gasMult: 0.92,
        path: [fromToken.symbol, 'RFQ Preview', toToken.symbol],
      },
    ];

    for (const ref of refs) {
      const out = grossOut * (1 - ref.feePct);
      const gas = chain.avgGasUsd * ref.gasMult;
      const destUsd = out * toPriceUsd;
      routes.push({
        id: ref.id,
        provider: ref.provider,
        label: ref.label,
        sourceStatus: 'REFERENCE_PREVIEW',
        outputAmount: out,
        minReceived: out * (1 - slippagePct / 100),
        priceImpactPct: ref.feePct * 100,
        estimatedGasUsd: gas,
        netValueUsd: Math.max(0, destUsd - gas),
        routePath: ref.path,
        expiresAt,
        executable: false,
      });
    }
  }

  routes.sort((a, b) => b.netValueUsd - a.netValueUsd);

  return {
    routes,
    fromPriceUsd,
    toPriceUsd,
    quoteSource: routes.some((r) => r.sourceStatus === 'LIVE_API_QUOTE')
      ? 'ParaSwap v5 Live + Spot Ref'
      : routes.length > 0
        ? 'Binance Vision Spot Ref (Preview)'
        : 'Unavailable',
  };
}
