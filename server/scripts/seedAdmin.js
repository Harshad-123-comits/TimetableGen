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
 * Seeds the initial ADMIN user if no ADMIN exists.
 */
async function seedInitialAdmin({
  name = process.env.SEED_ADMIN_NAME || 'System Administrator',
  email = process.env.SEED_ADMIN_EMAIL || 'admin@timetablegen.local',
  password = process.env.SEED_ADMIN_PASSWORD || 'Admin@12345',
} = {}) {
  const existingAdmin = await User.findOne({ role: 'ADMIN' });
  if (existingAdmin) {
    return { created: false, user: existingAdmin };
  }

  const existingByEmail = await User.findOne({ email: email.toLowerCase() });
  if (existingByEmail) {
    existingByEmail.role = 'ADMIN';
    await existingByEmail.save();
    return { created: false, promoted: true, user: existingByEmail };
  }

  const admin = await User.create({
    name,
    email: email.toLowerCase(),
    password,
    role: 'ADMIN',
  });
  return { created: true, user: admin };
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
