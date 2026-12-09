declare global {
  namespace Express {
    interface AuthenticatedUser {
      id: string;
      email: string;
      fullName: string;
    }

    interface AuthenticatedSession {
      idHash: string;
      csrfToken: string;
      expiresAt: Date;
      createdAt: Date;
    }

    interface Request {
      user?: AuthenticatedUser;
      session?: AuthenticatedSession;
    }
  }
}

export {};
