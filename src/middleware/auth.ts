import type { Request, Response, NextFunction } from 'express';

export interface LocalWorkspaceUser {
  uid: string;
  email: string;
  name: string;
}

export interface AuthRequest extends Request {
  user?: LocalWorkspaceUser;
  dbUserId?: string;
}

const DEFAULT_LOCAL_UID = 'local-desktop-researcher';
const DEFAULT_LOCAL_EMAIL = 'researcher@localhost';
const DEFAULT_LOCAL_NAME = 'Local Researcher';

export const attachLocalWorkspace = (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): void => {
  req.user = {
    uid: process.env['LOCAL_USER_ID']?.trim() || DEFAULT_LOCAL_UID,
    email: process.env['LOCAL_USER_EMAIL']?.trim() || DEFAULT_LOCAL_EMAIL,
    name: process.env['LOCAL_USER_NAME']?.trim() || DEFAULT_LOCAL_NAME,
  };
  next();
};
