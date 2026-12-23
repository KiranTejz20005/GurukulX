import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import { AuthUser } from './auth.types';

export const IS_PUBLIC_KEY = 'isPublic';
/** Opt a route (or controller) out of the global auth guard. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const SESSION_ONLY_KEY = 'sessionOnly';
/** For a signed-in person only: API keys are refused, whatever their scopes. */
export const SessionOnly = () => SetMetadata(SESSION_ONLY_KEY, true);

export { Roles, ROLES_KEY } from './roles.decorator';

/** The authenticated principal: `{ id, workspaceId, role }`. Never read identity from headers. */
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => {
    return ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
  },
);

/** The authenticated workspace id (from the validated token + membership). */
export const WorkspaceId = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): string => {
    return ctx.switchToHttp().getRequest<{ user: AuthUser }>().user.workspaceId;
  },
);
