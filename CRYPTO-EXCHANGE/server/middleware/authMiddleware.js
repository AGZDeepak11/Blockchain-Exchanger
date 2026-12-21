import jwt from 'jsonwebtoken';
import { env } from '../config/environment.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

export async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      throw new ApiError(401, 'Authentication token is required', 'UNAUTHORIZED');
    }
    const token = authHeader.slice(7).trim();
    const payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });

    const session = await Session.findOne({
      tokenId: payload.jti,
      userId: payload.sub,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    });

    if (!session) {
      throw new ApiError(401, 'Session is invalid or expired', 'SESSION_EXPIRED');
    }

    const user = await User.findById(payload.sub);
    if (!user || user.accountStatus !== 'ACTIVE') {
      throw new ApiError(403, 'User account is restricted or inactive', 'ACCOUNT_RESTRICTED');
    }

    req.user = {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      sessionId: session._id.toString(),
      tokenId: payload.jti,
    };
    next();
  } catch (err) {
    if (err instanceof ApiError) {
      next(err);
      return;
    }
    next(new ApiError(401, 'Invalid or expired authentication token', 'INVALID_TOKEN'));
  }
}
