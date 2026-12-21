import { Router } from 'express';
import { param } from 'express-validator';
import {
  createOrder,
  deleteOrder,
  getOrderById,
  getOrders,
} from '../controllers/orderController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validationMiddleware.js';
import { createOrderValidator } from '../validators/orderValidator.js';

const router = Router();
const idParamValidator = [param('id').isMongoId().withMessage('Invalid order ID')];

router.use(authenticate);
router.post('/', createOrderValidator, validateRequest, createOrder);
router.get('/', getOrders);
router.get('/:id', idParamValidator, validateRequest, getOrderById);
router.delete('/:id', idParamValidator, validateRequest, deleteOrder);

export default router;
