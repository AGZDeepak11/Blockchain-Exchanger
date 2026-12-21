import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { runWithDbTransaction } from '../config/database.js';
import { env } from '../config/environment.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import { initializeUserWallets } from '../services/walletService.js';
import { ApiError } from '../utils/ApiError.js';
import { sendResponse } from '../utils/ApiResponse.js';

const BCRYPT_ROUNDS = 10;
const SESSION_DAYS = 7;

async function issueAuthSession(user, req, session = null) {
  const tokenId = randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  await Session.create(
    [
      {
        userId: user._id,
        tokenId,
        ipAddress: req.ip || req.socket?.remoteAddress || '127.0.0.1',
        userAgent: req.headers['user-agent'] || 'Web Client',
        expiresAt,
      },
    ],
    session ? { session } : {},
  );

  const token = jwt.sign(
    {
      sub: user._id.toString(),
      jti: tokenId,
      role: user.role,
      email: user.email,
    },
    env.jwtSecret,
    { algorithm: 'HS256', expiresIn: `${SESSION_DAYS}d` },
  );

  return { token, expiresAt: expiresAt.toISOString(), user: user.toJSON() };
}

export async function register(req, res, next) {
  try {
    const name = String(req.body.name).trim();
    const email = String(req.body.email).trim().toLowerCase();
    const password = String(req.body.password);

    const existing = await User.findOne({ email });
    if (existing) {
      throw new ApiError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const payload = await runWithDbTransaction(async (session) => {
      const [user] = await User.create(
        [
          {
            name,
            email,
            passwordHash,
            role: 'USER',
            accountStatus: 'ACTIVE',
          },
        ],
        session ? { session } : {},
      );

      await initializeUserWallets(user._id.toString(), session, false);
      return issueAuthSession(user, req, session);
    });

    sendResponse(res, 201, 'Account registered cleanly with zero initial balances', payload);
  } catch (err) {
    next(err);
  }
}

export async function login(req, res, next) {
  try {
    const email = String(req.body.email).trim().toLowerCase();
    const password = String(req.body.password);

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user) {
      throw new ApiError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }
    if (user.accountStatus !== 'ACTIVE') {
      throw new ApiError(403, `Account is currently ${user.accountStatus}`, 'ACCOUNT_RESTRICTED');
    }

    const passwordOk = await bcrypt.compare(password, user.passwordHash);
    if (!passwordOk) {
      throw new ApiError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const payload = await issueAuthSession(user, req);
    sendResponse(res, 200, 'Signed in successfully', payload);
  } catch (err) {
    next(err);
  }
}

export async function getProfile(req, res, next) {
  try {
    const [user, sessions] = await Promise.all([
      User.findById(req.user.id),
      Session.find({
        userId: req.user.id,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      }).sort({ createdAt: -1 }),
    ]);

    if (!user) {
      throw new ApiError(404, 'User profile not found', 'USER_NOT_FOUND');
    }

    sendResponse(res, 200, 'Profile fetched', {
      user: user.toJSON(),
      sessions: sessions.map((s) => ({
        ...s.toJSON(),
        isCurrent: s._id.toString() === req.user.sessionId,
      })),
    });
  } catch (err) {
    next(err);
  }
}

export async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body;
    const user = await User.findById(req.user.id).select('+passwordHash');
    if (!user) {
      throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
    }

    const ok = await bcrypt.compare(String(currentPassword), user.passwordHash);
    if (!ok) {
      throw new ApiError(401, 'Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
    }

    user.passwordHash = await bcrypt.hash(String(newPassword), BCRYPT_ROUNDS);
    await user.save();

    // Revoke other active sessions upon password rotation
    await Session.updateMany(
      { userId: req.user.id, _id: { $ne: req.user.sessionId }, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );

    sendResponse(res, 200, 'Password updated and secondary sessions revoked', { updated: true });
  } catch (err) {
    next(err);
  }
}

export async function updateSecuritySettings(req, res, next) {
  try {
    const { tradeConfirmationsEnabled } = req.body;
    const user = await User.findByIdAndUpdate(
      req.user.id,
      { $set: { tradeConfirmationsEnabled: Boolean(tradeConfirmationsEnabled) } },
      { new: true },
    );
    if (!user) {
      throw new ApiError(404, 'User not found', 'USER_NOT_FOUND');
    }
    sendResponse(res, 200, 'Security settings updated', { user: user.toJSON() });
  } catch (err) {
    next(err);
  }
}

export async function revokeSession(req, res, next) {
  try {
    const session = await Session.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
      { new: true },
    );
    if (!session) {
      throw new ApiError(404, 'Active session not found', 'SESSION_NOT_FOUND');
    }
    sendResponse(res, 200, 'Session revoked cleanly', { revokedId: req.params.id });
  } catch (err) {
    next(err);
  }
}

export async function logout(req, res, next) {
  try {
    await Session.updateOne(
      { _id: req.user.sessionId, userId: req.user.id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
    sendResponse(res, 200, 'Logged out and session revoked', { loggedOut: true });
  } catch (err) {
    next(err);
  }
}
