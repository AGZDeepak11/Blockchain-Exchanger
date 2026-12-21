import {
  getSupportedAssets,
  getUserWallets,
  getWalletTransactions,
  simulateDeposit,
  simulateWithdraw,
} from '../services/walletService.js';
import { sendResponse } from '../utils/ApiResponse.js';

export async function getWalletOverview(req, res, next) {
  try {
    const wallets = await getUserWallets(req.user.id);
    sendResponse(res, 200, 'Paper wallets fetched', {
      isSimulated: true,
      disclaimer: 'Internal paper-trading balances only. No real blockchain funds.',
      wallets,
    });
  } catch (err) {
    next(err);
  }
}

export async function getAssetsList(_req, res, next) {
  try {
    const assets = await getSupportedAssets();
    sendResponse(res, 200, 'Supported assets fetched', assets.map((a) => a.toJSON()));
  } catch (err) {
    next(err);
  }
}

export async function getTransactions(req, res, next) {
  try {
    const tx = await getWalletTransactions(req.user.id, {
      asset: req.query.asset,
      type: req.query.type,
      page: req.query.page,
      limit: req.query.limit,
    });
    sendResponse(res, 200, 'Transaction ledger fetched', tx);
  } catch (err) {
    next(err);
  }
}

export async function depositSimulated(req, res, next) {
  try {
    const result = await simulateDeposit(
      req.user.id,
      req.body.assetSymbol,
      req.body.amount,
      req.body.note,
    );
    sendResponse(res, 201, 'Simulated paper deposit credited', result);
  } catch (err) {
    next(err);
  }
}

export async function withdrawSimulated(req, res, next) {
  try {
    const result = await simulateWithdraw(
      req.user.id,
      req.body.assetSymbol,
      req.body.amount,
      req.body.destination,
    );
    sendResponse(res, 201, 'Simulated paper withdrawal debited', result);
  } catch (err) {
    next(err);
  }
}
