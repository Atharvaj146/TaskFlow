import { Role, WorkspaceMember } from '@prisma/client';

export interface AuthUser {
  id: string;
  email: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      workspaceMember?: WorkspaceMember;
    }
  }
}
