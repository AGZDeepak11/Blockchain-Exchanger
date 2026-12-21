import { Router } from 'express';
import {
  depositSimulated,
  getAssetsList,
  getTransactions,
  getWalletOverview,
  withdrawSimulated,
} from '../controllers/walletController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validationMiddleware.js';
import { simulateWalletTransferValidator } from '../validators/orderValidator.js';

const router = Router();

router.get('/assets', getAssetsList);
router.use(authenticate);
router.get('/', getWalletOverview);
router.get('/transactions', getTransactions);
router.post('/simulate-deposit', simulateWalletTransferValidator, validateRequest, depositSimulated);
router.post('/simulate-withdraw', simulateWalletTransferValidator, validateRequest, withdrawSimulated);

export default router;
