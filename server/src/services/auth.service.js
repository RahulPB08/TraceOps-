import bcrypt from "bcrypt";
import { User } from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import { signAccessToken } from "../utils/jwt.js";

const BCRYPT_SALT_ROUNDS = 10;
// Fixed hash so unknown emails pay the same bcrypt comparison cost as known ones.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync("traceops-timing-equalizer", BCRYPT_SALT_ROUNDS);

function serializeUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt
  };
}

export async function registerUser({ name, email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail }).lean();

  if (existing) {
    throw new AppError(409, "EMAIL_ALREADY_EXISTS", "An account with this email already exists");
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

  let user;
  try {
    user = await User.create({
      name,
      email: normalizedEmail,
      passwordHash
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw new AppError(409, "EMAIL_ALREADY_EXISTS", "An account with this email already exists");
    }
    throw err;
  }

  const token = signAccessToken(user);
  return {
    token,
    user: serializeUser(user)
  };
}

export async function loginUser({ email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select("+passwordHash");

  const isPasswordValid = await bcrypt.compare(password, user?.passwordHash || DUMMY_PASSWORD_HASH);
  if (!user || !isPasswordValid) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  const token = signAccessToken(user);
  return {
    token,
    user: serializeUser(user)
  };
}

export async function getCurrentUser(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError(404, "USER_NOT_FOUND", "User not found");
  }
  return serializeUser(user);
}
