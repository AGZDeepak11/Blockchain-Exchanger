import { Router } from 'express';
import {
  getMarketCandles,
  getMarketDetail,
  getMarketTicker,
  listMarkets,
} from '../controllers/marketController.js';

const router = Router();

router.get('/', listMarkets);
router.get('/ticker', getMarketTicker);
router.get('/candles', getMarketCandles);
router.get('/:symbol', getMarketDetail);

export default router;
