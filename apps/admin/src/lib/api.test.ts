import { MarketDataSource } from '@visionx/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminApi, AdminOverview, getAdminApiBaseUrl } from './api';

describe('Admin Control Center API Config', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('resolves default API base URL', () => {
    expect(getAdminApiBaseUrl()).toBe('http://127.0.0.1:4000/api/v1');
  });

  it('fetches AdminOverview with typed marketTelemetry contract', async () => {
    const mockOverview: AdminOverview = {
      totalUsers: 4,
      activeUsers: 4,
      pendingKycCount: 1,
      openOrdersCount: 36,
      totalTradesCount: 12,
      volume24hUsdt: '124500.00',
      feeRevenueByAsset: [{ assetSymbol: 'USDT', balance: '142.50' }],
      reconciliationSummary: {
        isBalanced: true,
        totalTransactionsChecked: 24,
        walletMismatchCount: 0,
      },
      sandboxLiquidity: {
        enabled: true,
        botEmail: 'liquidity-bot@visionx.local',
        label: 'SANDBOX_LIQUIDITY',
        activeQuotesCount: 36,
        lastTickAt: '2026-12-14T05:30:00.000Z',
      },
      marketTelemetry: {
        activeProvider: 'SYNTHETIC',
        fallbackActive: true,
        updatedAt: '2026-12-14T05:35:00.000Z',
        pairs: [
          {
            symbol: 'BTC/USDT',
            source: MarketDataSource.SYNTHETIC,
            provider: 'SYNTHETIC',
            sourceLabel: 'SYNTHETIC (VISIONX Simulated Feed)',
            lastPrice: '48820.00',
            priceChangePercent24h: '1.42',
            bestBid: '48790.71',
            bestAsk: '48849.29',
            spread: '58.58',
            internalLastPrice: '48819.96',
            isStale: false,
            updatedAt: '2026-12-14T05:35:00.000Z',
          },
          {
            symbol: 'ETH/USDT',
            source: MarketDataSource.EXTERNAL_REFERENCE,
            provider: 'COINBASE',
            sourceLabel: 'EXTERNAL_REFERENCE (COINBASE)',
            lastPrice: '2680.50',
            priceChangePercent24h: '-0.35',
            bestBid: '2678.89',
            bestAsk: '2682.11',
            spread: '3.22',
            internalLastPrice: null,
            isStale: false,
            updatedAt: '2026-12-14T05:35:00.000Z',
          },
        ],
      },
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockOverview,
    });
    vi.stubGlobal('fetch', fetchMock);

    const overview = await adminApi.getOverview();

    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:4000/api/v1/admin/overview', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      body: undefined,
    });
    expect(overview.marketTelemetry?.activeProvider).toBe('SYNTHETIC');
    expect(overview.marketTelemetry?.fallbackActive).toBe(true);
    expect(overview.marketTelemetry?.pairs).toHaveLength(2);
    expect(overview.marketTelemetry?.pairs[0]).toMatchObject({
      symbol: 'BTC/USDT',
      provider: 'SYNTHETIC',
      bestBid: '48790.71',
      bestAsk: '48849.29',
      spread: '58.58',
      internalLastPrice: '48819.96',
    });
    expect(overview.sandboxLiquidity.activeQuotesCount).toBe(36);
  });

  it('supports legacy AdminOverview payloads without marketTelemetry', async () => {
    const legacyOverview: AdminOverview = {
      totalUsers: 2,
      activeUsers: 2,
      pendingKycCount: 0,
      openOrdersCount: 0,
      totalTradesCount: 0,
      volume24hUsdt: '0.00',
      feeRevenueByAsset: [],
      reconciliationSummary: {
        isBalanced: true,
        totalTransactionsChecked: 0,
        walletMismatchCount: 0,
      },
      sandboxLiquidity: {
        enabled: false,
        botEmail: 'liquidity-bot@visionx.local',
        label: 'SANDBOX_LIQUIDITY',
        activeQuotesCount: 0,
        lastTickAt: null,
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => legacyOverview,
      }),
    );

    const overview = await adminApi.getOverview();
    expect(overview.marketTelemetry).toBeUndefined();
    expect(overview.sandboxLiquidity.enabled).toBe(false);
  });
});
