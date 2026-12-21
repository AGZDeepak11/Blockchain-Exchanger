import { Router } from 'express';
import {
  getPortfolioOverview,
  getPortfolioPerformance,
} from '../controllers/portfolioController.js';
import { authenticate } from '../middleware/authMiddleware.js';

const router = Router();

router.use(authenticate);
router.get('/', getPortfolioOverview);
router.get('/performance', getPortfolioPerformance);

export default router;
