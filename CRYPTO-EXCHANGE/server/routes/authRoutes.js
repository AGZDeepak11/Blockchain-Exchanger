import { Router } from 'express';
import { body, param } from 'express-validator';
import {
  changePassword,
  getProfile,
  login,
  logout,
  register,
  revokeSession,
  updateSecuritySettings,
} from '../controllers/authController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { authLimiter } from '../middleware/rateLimiter.js';
import { validateRequest } from '../middleware/validationMiddleware.js';
import {
  changePasswordValidator,
  loginValidator,
  registerValidator,
} from '../validators/authValidator.js';

const router = Router();

router.post('/register', authLimiter, registerValidator, validateRequest, register);
router.post('/login', authLimiter, loginValidator, validateRequest, login);
router.get('/profile', authenticate, getProfile);
router.post('/logout', authenticate, logout);
router.patch('/password', authenticate, authLimiter, changePasswordValidator, validateRequest, changePassword);
router.patch(
  '/security',
  authenticate,
  [body('tradeConfirmationsEnabled').isBoolean().withMessage('tradeConfirmationsEnabled must be boolean')],
  validateRequest,
  updateSecuritySettings,
);
router.delete(
  '/sessions/:id',
  authenticate,
  [param('id').isMongoId().withMessage('Invalid session identifier')],
  validateRequest,
  revokeSession,
);

export default router;
