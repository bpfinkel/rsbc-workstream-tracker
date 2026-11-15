// The public community-forum question form (/forum) and the committee's view
// of what comes in (/forum-questions). Shared by the pages and API routes; no
// Node-only imports, so the browser can use it too.
//
// For the next forum, change FORUM_EVENT. Questions are stored against its
// date, so the committee page shows only the current forum's questions and
// earlier ones stay in the table untouched.
export const FORUM_EVENT = {
  date: '2026-12-09',
  title: 'Community Forum',
  // Shown under the title on the public page. Leave blank to omit.
  when: 'Wednesday, December 9, 2026',
  where: ''
};

export const FORUM_AFFILIATIONS = [
  'Riverside School parent',
  'Riverside neighbor',
  'Greenwich resident',
  'School staff',
  'Other'
];

export const FORUM_LIMITS = {
  name: 120,
  email: 200,
  question: 2000
};

export const FORUM_STATUSES = ['new', 'answered', 'dismissed'];
