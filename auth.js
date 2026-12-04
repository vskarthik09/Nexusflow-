import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { User } from './models.js';

export async function signup(req, res) {
  const { name, email, password } = req.body || {};
  if (!name?.trim() || !email?.trim() || !password || password.length < 8)
    return res.status(400).json({ message: 'Name, email and password (8+ characters) are required.' });
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ name: name.trim(), email: email.trim(), passwordHash });
    return res.status(201).json(session(user));
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ message: 'Email already registered.' });
    throw e;
  }
}
export async function login(req, res) {
  const { email, password } = req.body || {};
  const user = await User.findOne({ email: String(email || '').toLowerCase().trim() });
  if (!user || !(await bcrypt.compare(password || '', user.passwordHash)))
    return res.status(401).json({ message: 'Invalid email or password.' });
  return res.json(session(user));
}
function session(user) {
  const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: '12h' });
  return { token, user: { id: user.id, name: user.name, email: user.email } };
}
export function requireAuth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = payload.sub;
    next();
  } catch { res.status(401).json({ message: 'Authentication required. Please sign in.' }); }
}
