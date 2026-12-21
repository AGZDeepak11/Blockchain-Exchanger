import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { UserStatus } from '@prisma/client';
import { RoleType } from '@visionx/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ROLES_KEY, RequestUser } from './auth.decorators';

interface AccessJwtPayload {
  sub: string;
  sid: string;
  email: string;
  roles: RoleType[];
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: RequestUser;
    }>();

    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Missing bearer access token',
      });
    }

    const token = authHeader.slice(7).trim();
    let payload: AccessJwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<AccessJwtPayload>(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      });
    } catch {
      throw new UnauthorizedException({
        code: 'INVALID_ACCESS_TOKEN',
        message: 'Invalid or expired access token',
      });
    }

    const session = await this.prisma.session.findUnique({
      where: { id: payload.sid },
      include: {
        user: {
          include: { roles: true },
        },
      },
    });

    if (!session || session.revokedAt !== null || session.expiresAt < new Date()) {
      throw new UnauthorizedException({
        code: 'SESSION_REVOKED',
        message: 'Session has been revoked or expired',
      });
    }

    if (
      session.user.status === UserStatus.SUSPENDED ||
      session.user.status === UserStatus.LOCKED ||
      session.user.status === UserStatus.CLOSED
    ) {
      throw new ForbiddenException({
        code: 'ACCOUNT_RESTRICTED',
        message: `Account status is ${session.user.status}`,
      });
    }

    request.user = {
      userId: session.user.id,
      sessionId: session.id,
      email: session.user.email,
      roles: session.user.roles.map((r) => r.role as unknown as RoleType),
    };

    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<RoleType[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: RequestUser }>();
    const userRoles = request.user?.roles ?? [];
    const hasMatch = requiredRoles.some((role) => userRoles.includes(role));
    if (!hasMatch) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_ROLE',
        message: 'You do not have permission to access this resource',
      });
    }
    return true;
  }
}
