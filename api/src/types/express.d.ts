import { WorkspaceMember } from '@prisma/client';

export interface AuthUser {
  id: string;
  email: string;
  /** Refresh-token family id of the current login session */
  sessionId?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      workspaceMember?: WorkspaceMember;
    }
  }
}
