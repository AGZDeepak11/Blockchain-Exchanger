import { Router } from 'express';
import { buyCrypto, getTradeHistory, sellCrypto } from '../controllers/tradeController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validationMiddleware.js';
import { tradeExecutionValidator } from '../validators/tradeValidator.js';

const router = Router();

router.use(authenticate);
router.post('/buy', tradeExecutionValidator, validateRequest, buyCrypto);
router.post('/sell', tradeExecutionValidator, validateRequest, sellCrypto);
router.get('/history', getTradeHistory);

export default router;
