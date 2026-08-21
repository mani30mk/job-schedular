import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User } from '../../models';
import { env } from '../../config/env';
import { RegisterInput, LoginInput } from './auth.validation';

export class AuthService {
  async register(input: RegisterInput) {
    const existingUser = await User.findOne({ email: input.email });
    if (existingUser) {
      throw Object.assign(new Error('User with this email already exists'), {
        statusCode: 409,
        code: 'USER_EXISTS',
      });
    }

    const hashedPassword = await bcrypt.hash(input.password, 12);

    const user = await User.create({
      email: input.email,
      password: hashedPassword,
      name: input.name,
    });

    const tokens = this.generateTokens(user.id, user.role);

    return {
      user: user.toJSON(),
      ...tokens,
    };
  }

  async login(input: LoginInput) {
    const user = await User.findOne({ email: input.email });
    if (!user) {
      throw Object.assign(new Error('Invalid email or password'), {
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
      });
    }

    const isPasswordValid = await bcrypt.compare(input.password, user.password);
    if (!isPasswordValid) {
      throw Object.assign(new Error('Invalid email or password'), {
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
      });
    }

    const tokens = this.generateTokens(user.id, user.role);

    return {
      user: user.toJSON(),
      ...tokens,
    };
  }

  async refreshToken(refreshToken: string) {
    try {
      const decoded = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as {
        userId: string;
        role: string;
      };

      const user = await User.findById(decoded.userId);
      if (!user) {
        throw Object.assign(new Error('User not found'), {
          statusCode: 401,
          code: 'USER_NOT_FOUND',
        });
      }

      const tokens = this.generateTokens(user.id, user.role);

      return {
        user: user.toJSON(),
        ...tokens,
      };
    } catch (error) {
      throw Object.assign(new Error('Invalid refresh token'), {
        statusCode: 401,
        code: 'INVALID_TOKEN',
      });
    }
  }

  private generateTokens(userId: string, role: string) {
    const accessToken = jwt.sign({ userId, role }, env.JWT_SECRET, {
      expiresIn: env.JWT_EXPIRES_IN,
    } as jwt.SignOptions);

    const refreshToken = jwt.sign({ userId, role }, env.JWT_REFRESH_SECRET, {
      expiresIn: env.JWT_REFRESH_EXPIRES_IN,
    } as jwt.SignOptions);

    return { accessToken, refreshToken };
  }
}

export const authService = new AuthService();
