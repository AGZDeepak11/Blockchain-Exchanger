import { Trade } from '../models/Trade.js';
import { Transaction } from '../models/Transaction.js';
import { addDec, cmpDec, dec, divDec, mulDec, subDec } from '../utils/decimal.js';
import { marketDataService } from './marketDataService.js';
import { getUserWallets } from './walletService.js';

export async function getUserPortfolio(userId) {
  const [wallets, markets, trades, transactions] = await Promise.all([
    getUserWallets(userId),
    marketDataService.getAllMarkets(),
    Trade.find({
      $or: [{ buyerUserId: userId }, { sellerUserId: userId }],
    }).sort({ executionTimestamp: 1 }),
    Transaction.find({ userId }).sort({ timestamp: -1 }).limit(100),
  ]);

  const priceMap = new Map();
  priceMap.set('USDT', { price: dec(1), change24hPct: 0 });
  for (const m of markets) {
    priceMap.set(m.baseAsset, {
      price: m.price !== null && m.price !== undefined && Number(m.price) > 0 ? dec(m.price) : null,
      change24hPct: m.change24hPct ?? null,
    });
  }

  // Compute cost basis per asset via FIFO/weighted average from paper trades
  const basisMap = new Map();
  let totalRealizedPnl = dec(0);
  let totalFeesPaidUsdt = dec(0);

  for (const t of trades) {
    const [base] = t.tradingPair.split('/');
    const qty = dec(t.quantity);
    const price = dec(t.executionPrice);
    const fee = divDec(t.fee, '2');
    totalFeesPaidUsdt = addDec(totalFeesPaidUsdt, fee);

    const state = basisMap.get(base) || { qty: dec(0), cost: dec(0) };
    if (t.buyerUserId.toString() === userId.toString()) {
      state.qty = addDec(state.qty, qty);
      state.cost = addDec(state.cost, mulDec(qty, price));
      basisMap.set(base, state);
    } else if (cmpDec(state.qty, 0) > 0) {
      const avgCost = divDec(state.cost, state.qty);
      const soldQty = cmpDec(qty, state.qty) <= 0 ? qty : state.qty;
      const soldCost = mulDec(soldQty, avgCost);
      const realized = subDec(mulDec(soldQty, price), soldCost);
      totalRealizedPnl = addDec(totalRealizedPnl, realized);
      state.qty = subDec(state.qty, soldQty);
      state.cost = cmpDec(state.cost, soldCost) > 0 ? subDec(state.cost, soldCost) : dec(0);
      basisMap.set(base, state);
    }
  }

  let totalBalanceUsdt = dec(0);
  let availableBalanceUsdt = dec(0);
  let lockedBalanceUsdt = dec(0);
  let totalUnrealizedPnl = dec(0);

  const holdings = wallets.map((w) => {
    const pInfo = priceMap.get(w.assetSymbol) || { price: null, change24hPct: null };
    const avail = dec(w.availableBalance);
    const locked = dec(w.lockedBalance);
    const totalQty = addDec(avail, locked);
    const hasPrice = pInfo.price !== null;

    const availUsdt = hasPrice ? mulDec(avail, pInfo.price) : cmpDec(avail, 0) === 0 ? dec(0) : null;
    const lockedUsdt = hasPrice ? mulDec(locked, pInfo.price) : cmpDec(locked, 0) === 0 ? dec(0) : null;
    const valueUsdt = hasPrice ? mulDec(totalQty, pInfo.price) : cmpDec(totalQty, 0) === 0 ? dec(0) : null;

    if (valueUsdt !== null) totalBalanceUsdt = addDec(totalBalanceUsdt, valueUsdt);
    if (availUsdt !== null) availableBalanceUsdt = addDec(availableBalanceUsdt, availUsdt);
    if (lockedUsdt !== null) lockedBalanceUsdt = addDec(lockedBalanceUsdt, lockedUsdt);

    const basis = basisMap.get(w.assetSymbol);
    let unrealizedPnl = dec(0);
    if (
      w.assetSymbol !== 'USDT' &&
      hasPrice &&
      basis &&
      cmpDec(basis.qty, 0) > 0 &&
      cmpDec(totalQty, 0) > 0
    ) {
      const avgCost = divDec(basis.cost, basis.qty);
      const trackedQty = cmpDec(totalQty, basis.qty) <= 0 ? totalQty : basis.qty;
      unrealizedPnl = mulDec(trackedQty, subDec(pInfo.price, avgCost));
      totalUnrealizedPnl = addDec(totalUnrealizedPnl, unrealizedPnl);
    }

    return {
      assetSymbol: w.assetSymbol,
      availableBalance: w.availableBalance,
      lockedBalance: w.lockedBalance,
      totalBalance: totalQty.toFixed(),
      unitPriceUsdt: hasPrice ? pInfo.price.toFixed() : null,
      change24hPct: pInfo.change24hPct,
      availableValueUsdt: availUsdt !== null ? availUsdt.toDecimalPlaces(2).toFixed(2) : null,
      lockedValueUsdt: lockedUsdt !== null ? lockedUsdt.toDecimalPlaces(2).toFixed(2) : null,
      totalValueUsdt: valueUsdt !== null ? valueUsdt.toDecimalPlaces(2).toFixed(2) : null,
      unrealizedPnlUsdt: unrealizedPnl.toDecimalPlaces(2).toFixed(2),
      isSimulated: true,
    };
  });

  const holdingsWithAllocation = holdings.map((h) => ({
    ...h,
    allocationPct:
      h.totalValueUsdt !== null && cmpDec(totalBalanceUsdt, 0) > 0
        ? mulDec(divDec(h.totalValueUsdt, totalBalanceUsdt), 100).toDecimalPlaces(2).toFixed(2)
        : '0.00',
  }));

  const netPnl = addDec(totalRealizedPnl, totalUnrealizedPnl);

  return {
    totalPortfolioBalance: totalBalanceUsdt.toDecimalPlaces(2).toFixed(2),
    availableBalance: availableBalanceUsdt.toDecimalPlaces(2).toFixed(2),
    lockedBalance: lockedBalanceUsdt.toDecimalPlaces(2).toFixed(2),
    realizedPnl: totalRealizedPnl.toDecimalPlaces(2).toFixed(2),
    unrealizedPnl: totalUnrealizedPnl.toDecimalPlaces(2).toFixed(2),
    totalProfitAndLoss: netPnl.toDecimalPlaces(2).toFixed(2),
    totalFeesPaid: totalFeesPaidUsdt.toDecimalPlaces(2).toFixed(2),
    tradeCount: trades.length,
    transactionCount: transactions.length,
    holdings: holdingsWithAllocation,
    isSimulated: true,
  };
}

export async function getUserPortfolioPerformance(userId) {
  const [portfolio, latestTransactions] = await Promise.all([
    getUserPortfolio(userId),
    Transaction.find({ userId }).sort({ timestamp: -1 }).limit(120),
  ]);

  const transactions = [...latestTransactions].reverse();
  const currentTotal = Number(portfolio.totalPortfolioBalance || 0);
  const points = [];

  if (transactions.length > 0) {
    let runningUsdtBaseline = 0;
    const step = Math.max(1, Math.floor(transactions.length / 24));
    for (let i = 0; i < transactions.length; i++) {
      const tx = transactions[i];
      if (
        tx.asset === 'USDT' &&
        (tx.transactionType === 'DEMO_GRANT' ||
          tx.transactionType === 'SIMULATED_DEPOSIT' ||
          tx.transactionType === 'SIMULATED_WITHDRAWAL')
      ) {
        runningUsdtBaseline += Number(tx.amount.toString());
      }
      if (i % step === 0 || i === transactions.length - 1) {
        const isLast = i === transactions.length - 1;
        points.push({
          label: new Date(tx.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          timestamp: new Date(tx.timestamp).toISOString(),
          equityUsdt: Number((isLast ? currentTotal : Math.max(0, runningUsdtBaseline)).toFixed(2)),
        });
      }
    }
  }

  return {
    currentEquityUsdt: portfolio.totalPortfolioBalance,
    totalProfitAndLoss: portfolio.totalProfitAndLoss,
    points,
  };
}
