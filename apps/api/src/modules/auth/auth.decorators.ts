import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';
import { RoleType } from '@visionx/shared';

export const ROLES_KEY = 'visionx_roles';
export const Roles = (...roles: RoleType[]) => SetMetadata(ROLES_KEY, roles);

export interface RequestUser {
  userId: string;
  sessionId: string;
  email: string;
  roles: RoleType[];
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestUser => {
    const request = ctx.switchToHttp().getRequest<{ user?: RequestUser }>();
    if (!request.user) {
      throw new Error('CurrentUser decorator used without JwtAuthGuard');
    }
    return request.user;
  },
);
