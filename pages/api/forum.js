import { FORUM_AFFILIATIONS, FORUM_LIMITS } from '../../lib/forum';
import { getForumOpen, hashIp, insertQuestion, recentFromIp } from '../../lib/forumStore';

// PUBLIC endpoint, reachable without signing in (middleware.js lets /api/forum
// through before the session check). It can only report whether the form is
// open and accept a new question. It never returns anything that was
// submitted, so nothing here exposes committee data or other people's
// questions.
//
// Abuse guards: a hidden honeypot field, a minimum time on the page, a
// per-address limit, and a silent drop of exact repeats.

const WINDOW_MS = 10 * 60 * 1000;
// Generous on purpose: at the forum itself many people share the venue's
// Wi-Fi, so they all arrive from one address.
const MAX_PER_WINDOW = 15;
const MIN_FILL_MS = 3000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || String(req.headers['x-real-ip'] || '') || req.socket?.remoteAddress || '';
}

function clean(value, max) {
  return String(value ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  try {
    if (req.method === 'GET') {
      return res.status(200).json({ open: await getForumOpen() });
    }

    if (req.method === 'POST') {
      const body = req.body || {};

      // Bots fill every field and submit instantly; answer them as if it
      // worked so they don't retry.
      const elapsed = Number(body.elapsed);
      if (body.website || !Number.isFinite(elapsed) || elapsed < MIN_FILL_MS) {
        return res.status(200).json({ ok: true });
      }

      if (!(await getForumOpen())) {
        return res.status(403).json({ error: 'Question submission is closed.' });
      }

      const name = clean(body.name, FORUM_LIMITS.name);
      const email = clean(body.email, FORUM_LIMITS.email);
      const affiliation = FORUM_AFFILIATIONS.includes(body.affiliation) ? body.affiliation : null;
      const question = clean(body.question, FORUM_LIMITS.question);

      if (!name) return res.status(400).json({ error: 'Please enter your name.' });
      if (!question) return res.status(400).json({ error: 'Please enter a question.' });
      if (email && !EMAIL_RE.test(email)) return res.status(400).json({ error: 'That email address does not look right.' });

      const ipHash = hashIp(clientIp(req));
      const recent = await recentFromIp(ipHash, new Date(Date.now() - WINDOW_MS).toISOString());
      if (recent.some((r) => r.question === question)) {
        return res.status(200).json({ ok: true });
      }
      if (recent.length >= MAX_PER_WINDOW) {
        return res.status(429).json({ error: 'Too many questions from this connection. Please try again in a few minutes.' });
      }

      await insertQuestion({ name, email: email || null, affiliation, question, ip_hash: ipHash });
      return res.status(200).json({ ok: true });
    }

    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    // Don't echo database errors to the public.
    console.error('forum submit failed', err);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}
