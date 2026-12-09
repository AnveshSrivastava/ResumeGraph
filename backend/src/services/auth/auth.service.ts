import { sql } from 'drizzle-orm';
import { db } from '../../config/db';
import { users } from '../../db/schema';
import { loginRequestSchema, registerRequestSchema } from '../../schemas/auth.schema';
import { AppError } from '../../middlewares/errorHandler';
import { PasswordService, passwordService as defaultPasswordService } from './password.service';
import { SessionService, sessionService as defaultSessionService } from './session.service';

export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthResult {
  user: PublicUser;
  sessionToken: string;
  csrfToken: string;
  expiresAt: Date;
}

const EMAIL_UNIQUE_CONSTRAINTS = new Set(['users_email_lower_uidx', 'users_email_unique']);

function isEmailUniqueViolationError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as {
    code?: unknown;
    constraint?: unknown;
    cause?: { code?: unknown; constraint?: unknown };
  };

  if (
    errObj.code === '23505' &&
    typeof errObj.constraint === 'string' &&
    EMAIL_UNIQUE_CONSTRAINTS.has(errObj.constraint)
  ) {
    return true;
  }

  return (
    errObj.cause?.code === '23505' &&
    typeof errObj.cause?.constraint === 'string' &&
    EMAIL_UNIQUE_CONSTRAINTS.has(errObj.cause.constraint)
  );
}

export class AuthService {
  constructor(
    private readonly database = db,
    private readonly passwords: PasswordService = defaultPasswordService,
    private readonly sessions: SessionService = defaultSessionService
  ) {}

  /**
   * Registers a new user and issues their initial session atomically inside one transaction.
   */
  async register(rawInput: unknown): Promise<AuthResult> {
    const input = registerRequestSchema.parse(rawInput);

    // Hash outside the DB transaction so connection/locks are not held during Argon2id work
    const passwordHash = await this.passwords.hashPassword(input.password);

    return this.database.transaction(async (tx) => {
      try {
        const [createdUser] = await tx
          .insert(users)
          .values({
            email: input.email,
            fullName: input.fullName,
            passwordHash,
          })
          .returning();

        const issuedSession = await this.sessions.createSession(createdUser.id, tx);

        return {
          user: {
            id: createdUser.id,
            email: createdUser.email,
            fullName: createdUser.fullName,
            createdAt: createdUser.createdAt,
            updatedAt: createdUser.updatedAt,
          },
          sessionToken: issuedSession.sessionToken,
          csrfToken: issuedSession.csrfToken,
          expiresAt: issuedSession.expiresAt,
        };
      } catch (error) {
        if (isEmailUniqueViolationError(error)) {
          throw new AppError(
            'An account with this email already exists',
            409,
            undefined,
            'EMAIL_ALREADY_EXISTS'
          );
        }
        throw error;
      }
    });
  }

  /**
   * Authenticates credentials with normalized email lookup, dummy hash verification on misses,
   * generic failure responses, and session rotation upon success.
   */
  async login(rawInput: unknown, previousSessionToken?: string): Promise<AuthResult> {
    const input = loginRequestSchema.parse(rawInput);

    const [user] = await this.database
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${input.email}`)
      .limit(1);

    if (!user) {
      await this.passwords.verifyDummy(input.password);
      throw new AppError('Invalid email or password', 401, undefined, 'INVALID_CREDENTIALS');
    }

    const valid = await this.passwords.verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      throw new AppError('Invalid email or password', 401, undefined, 'INVALID_CREDENTIALS');
    }

    const issuedSession = await this.sessions.rotateSession(user.id, previousSessionToken);

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      sessionToken: issuedSession.sessionToken,
      csrfToken: issuedSession.csrfToken,
      expiresAt: issuedSession.expiresAt,
    };
  }
}

export const authService = new AuthService();
