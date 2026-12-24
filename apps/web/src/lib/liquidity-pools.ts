import { getApiBaseUrl } from './exchange-api';

export interface LiquidityPool {
  pool: string;
  chain: string;
  project: string;
  symbol: string;
  tvlUsd: number;
  apy: number;
  apyBase: number | null;
  apyReward: number | null;
  apyMean30d: number | null;
  stablecoin: boolean;
  ilRisk: string;
  exposure: string;
  volumeUsd1d: number | null;
}

const MAJOR_PROJECTS = new Set([
  'uniswap-v3',
  'aave-v3',
  'lido',
  'curve-dex',
  'pancakeswap-amm-v3',
  'compound-v3',
  'raydium-amm',
  'aerodrome-slipstream',
  'pendle',
  'sky-lending',
  'spark',
  'morpho-blue',
  'jito',
]);

async function fetchWithTimeout(url: string, timeoutMs = 12000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchVerifiedLiquidityPools(): Promise<LiquidityPool[]> {
  const apiBase = getApiBaseUrl();

  // Prefer the backend's 5-min cached & gzip-compressed Top-150 slice (~25 KB vs ~12 MB raw)
  if (apiBase) {
    try {
      const proxyRes = await fetchWithTimeout(`${apiBase}/markets/liquidity-pools`, 12000);
      if (proxyRes.ok) {
        const body = (await proxyRes.json()) as { pools?: LiquidityPool[] };
        if (Array.isArray(body.pools)) {
          return body.pools;
        }
      }
    } catch {
      // fall through to direct public feed if backend proxy is unavailable
    }
  }

  const res = await fetchWithTimeout('https://yields.llama.fi/pools', 15000);
  if (!res.ok) {
    throw new Error(`DeFiLlama yields API responded HTTP ${res.status}`);
  }
  const payload = (await res.json()) as { data?: LiquidityPool[] };
  const rows = Array.isArray(payload.data) ? payload.data : [];

  // Keep verified active pools with meaningful TVL (>= $5M) and sane APY values
  return rows
    .filter(
      (p) =>
        p &&
        Number.isFinite(p.tvlUsd) &&
        p.tvlUsd >= 5_000_000 &&
        Number.isFinite(p.apy) &&
        p.apy >= 0 &&
        p.apy <= 500,
    )
    .sort((a, b) => {
      const aMajor = MAJOR_PROJECTS.has(a.project) ? 1 : 0;
      const bMajor = MAJOR_PROJECTS.has(b.project) ? 1 : 0;
      if (aMajor !== bMajor) return bMajor - aMajor;
      return b.tvlUsd - a.tvlUsd;
    })
    .slice(0, 150);
}

export function formatUsdCompact(value: number): string {
  if (!Number.isFinite(value)) return '$0';
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(2)}`;
}
