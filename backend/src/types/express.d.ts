declare global {
  namespace Express {
    interface AuthenticatedUser {
      id: string;
      email: string;
      fullName: string;
    }

    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export {};
