import { getUserFromRequest } from '../../lib/supabase/server';
import { isAdmin } from '../../lib/admin';
import { FORUM_STATUSES } from '../../lib/forum';
import { getForumOpen, listQuestions, setForumOpen, setQuestionStatus } from '../../lib/forumStore';

// Committee view of the public forum questions. Any signed-in member may read
// them (middleware.js already keeps out the public and limited accounts).
// Only admins see submitters' email addresses, change a question's status, or
// open and close the public form.
export default async function handler(req, res) {
  const user = await getUserFromRequest(req, res);
  const email = (user?.email || '').toLowerCase();
  if (!email) return res.status(401).json({ error: 'Unauthorized' });
  const admin = isAdmin(email);

  try {
    if (req.method === 'GET') {
      const [open, rows] = await Promise.all([getForumOpen(), listQuestions()]);
      const questions = admin ? rows : rows.map(({ email: _e, ...rest }) => rest);
      return res.status(200).json({ open, admin, questions });
    }

    if (!admin) return res.status(403).json({ error: 'Forbidden' });

    if (req.method === 'PATCH') {
      const { id, status } = req.body || {};
      const n = Number(id);
      if (!Number.isInteger(n) || n <= 0) return res.status(400).json({ error: 'Invalid id' });
      if (!FORUM_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
      const saved = await setQuestionStatus(n, status, email);
      if (!saved) return res.status(404).json({ error: 'Not found' });
      return res.status(200).json({ question: saved });
    }

    if (req.method === 'PUT') {
      const { open } = req.body || {};
      if (typeof open !== 'boolean') return res.status(400).json({ error: 'open must be true or false' });
      await setForumOpen(open, email);
      return res.status(200).json({ open });
    }

    res.setHeader('Allow', ['GET', 'PATCH', 'PUT']);
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
