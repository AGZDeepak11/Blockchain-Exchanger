import { runWithDbTransaction } from '../config/database.js';
import { Asset } from '../models/Asset.js';
import { Transaction } from '../models/Transaction.js';
import { Wallet } from '../models/Wallet.js';
import { emitNotificationNew, emitWalletUpdated } from '../sockets/socketHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { addDec, cmpDec, dec, subDec, toDecimal128 } from '../utils/decimal.js';

let assetsSeeded = false;

export const SUPPORTED_ASSETS = [
  { symbol: 'USDT', name: 'Tether USD (Paper Quote)', decimalPrecision: 2, isQuoteAsset: true, enabledStatus: true, minOrderQty: '1', tickSize: '0.01' },
  { symbol: 'BTC', name: 'Bitcoin', decimalPrecision: 8, isQuoteAsset: false, enabledStatus: true, minOrderQty: '0.00001', tickSize: '0.01' },
  { symbol: 'ETH', name: 'Ethereum', decimalPrecision: 8, isQuoteAsset: false, enabledStatus: true, minOrderQty: '0.001', tickSize: '0.01' },
  { symbol: 'SOL', name: 'Solana', decimalPrecision: 6, isQuoteAsset: false, enabledStatus: true, minOrderQty: '0.01', tickSize: '0.01' },
  { symbol: 'BNB', name: 'BNB', decimalPrecision: 6, isQuoteAsset: false, enabledStatus: true, minOrderQty: '0.01', tickSize: '0.01' },
  { symbol: 'XRP', name: 'XRP', decimalPrecision: 4, isQuoteAsset: false, enabledStatus: true, minOrderQty: '1', tickSize: '0.0001' },
  { symbol: 'ADA', name: 'Cardano', decimalPrecision: 4, isQuoteAsset: false, enabledStatus: true, minOrderQty: '1', tickSize: '0.0001' },
  { symbol: 'DOGE', name: 'Dogecoin', decimalPrecision: 4, isQuoteAsset: false, enabledStatus: true, minOrderQty: '10', tickSize: '0.00001' },
];

export async function ensureSeededAssets(force = false) {
  if (assetsSeeded && !force) return;
  for (const item of SUPPORTED_ASSETS) {
    await Asset.updateOne(
      { symbol: item.symbol },
      { $setOnInsert: item },
      { upsert: true },
    );
  }
  assetsSeeded = true;
}

export async function getSupportedAssets() {
  await ensureSeededAssets();
  return Asset.find({ enabledStatus: true }).sort({ isQuoteAsset: -1, symbol: 1 });
}

export async function initializeUserWallets(userId, session = null) {
  await ensureSeededAssets();

  for (const asset of SUPPORTED_ASSETS) {
    const existing = await Wallet.findOne({ userId, assetSymbol: asset.symbol }).session(session);
    if (!existing) {
      await Wallet.create(
        [
          {
            userId,
            assetSymbol: asset.symbol,
            availableBalance: toDecimal128('0'),
            lockedBalance: toDecimal128('0'),
            isSimulated: true,
          },
        ],
        session ? { session } : {},
      );
    }
  }
}

export async function getUserWallets(userId) {
  const wallets = await Wallet.find({ userId }).sort({ assetSymbol: 1 });
  return wallets.map((w) => w.toJSON());
}

export async function getOrCreateWallet(userId, assetSymbol, session = null) {
  const upper = assetSymbol.toUpperCase();
  let wallet = await Wallet.findOne({ userId, assetSymbol: upper }).session(session);
  if (!wallet) {
    const [created] = await Wallet.create(
      [
        {
          userId,
          assetSymbol: upper,
          availableBalance: toDecimal128('0'),
          lockedBalance: toDecimal128('0'),
          isSimulated: true,
        },
      ],
      session ? { session } : {},
    );
    wallet = created;
  }
  return wallet;
}

export async function updateWalletWithLedger(
  {
    userId,
    assetSymbol,
    deltaAvailable = '0',
    deltaLocked = '0',
    transactionType,
    amount = null,
    referenceId = null,
    description = '',
  },
  session = null,
) {
  const wallet = await getOrCreateWallet(userId, assetSymbol, session);
  const nextAvailable = addDec(wallet.availableBalance, deltaAvailable);
  const nextLocked = addDec(wallet.lockedBalance, deltaLocked);

  if (cmpDec(nextAvailable, 0) < 0) {
    throw new ApiError(
      400,
      `Insufficient available ${assetSymbol} balance`,
      'INSUFFICIENT_BALANCE',
    );
  }
  if (cmpDec(nextLocked, 0) < 0) {
    throw new ApiError(
      400,
      `Insufficient locked ${assetSymbol} balance`,
      'INSUFFICIENT_LOCKED_BALANCE',
    );
  }

  wallet.availableBalance = toDecimal128(nextAvailable);
  wallet.lockedBalance = toDecimal128(nextLocked);
  await wallet.save({ session });

  const txAmount =
    amount !== null
      ? dec(amount)
      : cmpDec(deltaAvailable, 0) !== 0
        ? dec(deltaAvailable)
        : dec(deltaLocked);

  await Transaction.create(
    [
      {
        userId,
        asset: assetSymbol.toUpperCase(),
        transactionType,
        amount: toDecimal128(txAmount),
        balanceAfterAvailable: wallet.availableBalance,
        balanceAfterLocked: wallet.lockedBalance,
        referenceId,
        description,
        status: 'COMPLETED',
      },
    ],
    session ? { session } : {},
  );

  return wallet;
}

export async function simulateDeposit(userId, assetSymbol, rawAmount, note = '') {
  const upper = typeof assetSymbol === 'string' ? assetSymbol.trim().toUpperCase() : '';
  const allowed = SUPPORTED_ASSETS.some((a) => a.symbol === upper);
  if (!allowed) {
    throw new ApiError(400, `Unsupported asset: ${upper}`, 'UNSUPPORTED_ASSET');
  }

  const amount = dec(rawAmount);
  if (cmpDec(amount, 0) <= 0 || cmpDec(amount, '10000000') > 0) {
    throw new ApiError(400, 'Simulated deposit must be between 0 and 10,000,000', 'INVALID_AMOUNT');
  }

  const ref = `SIM-DEP-${Date.now()}`;
  const updatedWallet = await runWithDbTransaction((session) =>
    updateWalletWithLedger(
      {
        userId,
        assetSymbol: upper,
        deltaAvailable: amount,
        transactionType: 'SIMULATED_DEPOSIT',
        amount,
        referenceId: ref,
        description: note || `[SIMULATED] Credited ${amount.toFixed()} ${upper} paper funds`,
      },
      session,
    ),
  );

  const wallets = await getUserWallets(userId);
  emitWalletUpdated(userId, wallets);
  emitNotificationNew(userId, {
    title: 'Simulated Deposit Completed',
    message: `Credited +${amount.toFixed()} ${upper} to paper wallet (non-real funds).`,
    type: 'WALLET',
    timestamp: new Date().toISOString(),
  });

  return { wallet: updatedWallet.toJSON(), referenceId: ref };
}

export async function simulateWithdraw(userId, assetSymbol, rawAmount, destination = '') {
  const upper = typeof assetSymbol === 'string' ? assetSymbol.trim().toUpperCase() : '';
  const allowed = SUPPORTED_ASSETS.some((a) => a.symbol === upper);
  if (!allowed) {
    throw new ApiError(400, `Unsupported asset: ${upper}`, 'UNSUPPORTED_ASSET');
  }

  const amount = dec(rawAmount);
  if (cmpDec(amount, 0) <= 0) {
    throw new ApiError(400, 'Simulated withdrawal must be greater than 0', 'INVALID_AMOUNT');
  }

  const ref = `SIM-WD-${Date.now()}`;
  const updatedWallet = await runWithDbTransaction((session) =>
    updateWalletWithLedger(
      {
        userId,
        assetSymbol: upper,
        deltaAvailable: subDec(0, amount),
        transactionType: 'SIMULATED_WITHDRAWAL',
        amount: subDec(0, amount),
        referenceId: ref,
        description:
          destination
            ? `[SIMULATED] Debited ${amount.toFixed()} ${upper} to ${destination}`
            : `[SIMULATED] Debited ${amount.toFixed()} ${upper} paper withdrawal`,
      },
      session,
    ),
  );

  const wallets = await getUserWallets(userId);
  emitWalletUpdated(userId, wallets);
  emitNotificationNew(userId, {
    title: 'Simulated Withdrawal Completed',
    message: `Debited -${amount.toFixed()} ${upper} from paper wallet (non-real funds).`,
    type: 'WALLET',
    timestamp: new Date().toISOString(),
  });

  return { wallet: updatedWallet.toJSON(), referenceId: ref };
}

export async function getWalletTransactions(userId, { asset, type, page = 1, limit = 25 } = {}) {
  const filter = { userId };
  if (asset) filter.asset = String(asset).toUpperCase();
  if (type) filter.transactionType = String(type).toUpperCase();

  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 25));
  const safePage = Math.max(1, Number(page) || 1);
  const skip = (safePage - 1) * safeLimit;

  const [rows, total] = await Promise.all([
    Transaction.find(filter).sort({ timestamp: -1 }).skip(skip).limit(safeLimit),
    Transaction.countDocuments(filter),
  ]);

  return {
    items: rows.map((r) => r.toJSON()),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}
