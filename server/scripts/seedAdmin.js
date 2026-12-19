const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const User = require('../models/User');
const { BCRYPT_HASH_REGEX } = require('../models/User');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

/**
 * One-time migration: hashes any legacy plaintext passwords stored in the User collection.
 */
async function migratePlaintextPasswords() {
  const users = await User.find({}).select('+password');
  let migrated = 0;
  for (const user of users) {
    if (user.password && !BCRYPT_HASH_REGEX.test(user.password)) {
      user.markModified('password');
      await user.save();
      migrated += 1;
    }
  }
  return migrated;
}

/**
 * Validates minimum admin password policy: >= 8 chars, at least 1 uppercase, 1 lowercase, and 1 digit or symbol.
 */
function assertPasswordPolicy(password) {
  const pw = typeof password === 'string' ? password : '';
  if (
    pw.length < 8 ||
    !/[A-Z]/.test(pw) ||
    !/[a-z]/.test(pw) ||
    !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(pw)
  ) {
    throw new Error(
      'SEED_ADMIN_PASSWORD does not meet minimum password policy (min 8 chars, uppercase, lowercase, and digit or symbol).'
    );
  }
}

/**
 * CLI-only, race-safe initial ADMIN creation/promotion.
 * Requires SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD with no insecure defaults.
 */
async function seedInitialAdmin({
  name = process.env.SEED_ADMIN_NAME || 'System Administrator',
  email = process.env.SEED_ADMIN_EMAIL,
  password = process.env.SEED_ADMIN_PASSWORD,
} = {}) {
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalizedEmail) {
    throw new Error('SEED_ADMIN_EMAIL is required (no default admin email is permitted).');
  }
  assertPasswordPolicy(password);

  const existingByEmail = await User.findOne({ email: normalizedEmail });
  if (existingByEmail) {
    if (existingByEmail.role !== 'ADMIN') {
      existingByEmail.role = 'ADMIN';
      await existingByEmail.save();
      return { created: false, promoted: true, user: existingByEmail };
    }
    return { created: false, user: existingByEmail };
  }

  const existingAdmin = await User.findOne({ role: 'ADMIN' });
  if (existingAdmin) {
    return { created: false, user: existingAdmin };
  }

  try {
    const admin = await User.create({
      name: String(name || 'System Administrator').trim(),
      email: normalizedEmail,
      password,
      role: 'ADMIN',
    });
    return { created: true, user: admin };
  } catch (err) {
    if (err && err.code === 11000) {
      const winner = await User.findOne({ email: normalizedEmail });
      if (winner) {
        if (winner.role !== 'ADMIN') {
          winner.role = 'ADMIN';
          await winner.save();
          return { created: false, promoted: true, user: winner };
        }
        return { created: false, user: winner };
      }
    }
    throw err;
  }
}

if (require.main === module) {
  (async () => {
    const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/timetable';
    await mongoose.connect(uri);
    const migrated = await migratePlaintextPasswords();
    const adminResult = await seedInitialAdmin();
    console.log(
      `Migration complete: ${migrated} plaintext password(s) hashed. Admin ${
        adminResult.created ? 'created' : 'already present'
      }: ${adminResult.user.email}`
    );
    await mongoose.disconnect();
    process.exit(0);
  })().catch(async (err) => {
    console.error('Seed/migration failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}

module.exports = {
  migratePlaintextPasswords,
  seedInitialAdmin,
};
