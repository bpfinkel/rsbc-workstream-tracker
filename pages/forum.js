import { useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import { FORUM_AFFILIATIONS, FORUM_EVENT, FORUM_LIMITS } from '../lib/forum';

// PUBLIC page: anyone can open it without signing in (see PUBLIC_EARLY_PATHS
// in middleware.js). It deliberately does not use components/Header, whose
// menu lists the committee's private sections; this header has the same look
// and no navigation.

function PublicHeader() {
  return (
    <div className="site-header">
      <header>
        <div className="header-left">
          <img src="/api/apple-touch-icon" alt="RSBC" className="header-mark" />
          <div className="header-titles">
            <h1>Riverside School Building Committee</h1>
            <div className="header-sub">{FORUM_EVENT.title}</div>
          </div>
        </div>
      </header>
      <div className="header-accent" />
    </div>
  );
}

const EMPTY = { name: '', email: '', affiliation: '', question: '', website: '' };

export default function ForumPage() {
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const startedAt = useRef(Date.now());

  useEffect(() => {
    fetch('/api/forum')
      .then((r) => r.json())
      .then((d) => setOpen(d.open !== false))
      .catch(() => setOpen(true));
  }, []);

  function set(field) {
    return (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Please enter your name.');
    if (!form.question.trim()) return setError('Please enter a question.');
    setSending(true);
    try {
      const res = await fetch('/api/forum', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, elapsed: Date.now() - startedAt.current })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 403) setOpen(false);
        throw new Error(data.error || 'Something went wrong. Please try again.');
      }
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  function another() {
    // Keep who they are; clear only the question.
    setForm((f) => ({ ...f, question: '' }));
    setSent(false);
    startedAt.current = Date.now();
  }

  const remaining = FORUM_LIMITS.question - form.question.length;

  return (
    <>
      <Head>
        <title>Riverside School Building Committee — Community Forum Questions</title>
        <meta name="description" content="Submit a question for the Riverside School Building Committee's community forum." />
      </Head>
      <PublicHeader />

      <main className="forum-public">
        <div className="forum-intro">
          <h2>Submit a Question</h2>
          {FORUM_EVENT.when || FORUM_EVENT.where ? (
            <div className="forum-when">
              {[FORUM_EVENT.when, FORUM_EVENT.where].filter(Boolean).join(' · ')}
            </div>
          ) : null}
          <p>
            The Riverside School Building Committee welcomes questions from the community about the
            Riverside School project. You can submit a question before the forum or during it. The
            committee will address as many questions as time allows and may combine similar ones.
          </p>
        </div>

        {open === null ? null : !open ? (
          <div className="modal forum-card forum-closed">
            <h3>Question submission is closed</h3>
            <p>Thank you for your interest. The committee is no longer accepting questions for this forum.</p>
          </div>
        ) : sent ? (
          <div className="modal forum-card forum-sent" role="status">
            <h3>Thank you</h3>
            <p>Your question was received by the committee.</p>
            <button type="button" className="btn-secondary" onClick={another}>Submit another question</button>
          </div>
        ) : (
          <form className="modal forum-card" onSubmit={submit} noValidate>
            <div className="field">
              <label htmlFor="forum-name">Name <span className="forum-req">required</span></label>
              <input id="forum-name" type="text" autoComplete="name" maxLength={FORUM_LIMITS.name} value={form.name} onChange={set('name')} required />
            </div>
            <div className="field">
              <label htmlFor="forum-email">Email <span className="forum-opt">optional</span></label>
              <input id="forum-email" type="email" autoComplete="email" inputMode="email" maxLength={FORUM_LIMITS.email} value={form.email} onChange={set('email')} />
              <div className="forum-hint">Seen only by the committee, in case it follows up with you.</div>
            </div>
            <div className="field">
              <label htmlFor="forum-affiliation">I am a <span className="forum-opt">optional</span></label>
              <select id="forum-affiliation" value={form.affiliation} onChange={set('affiliation')}>
                <option value="">Choose one</option>
                {FORUM_AFFILIATIONS.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="forum-question">Your question <span className="forum-req">required</span></label>
              <textarea id="forum-question" rows={6} maxLength={FORUM_LIMITS.question} value={form.question} onChange={set('question')} required />
              <div className={'forum-hint forum-count' + (remaining < 100 ? ' low' : '')}>{remaining} characters left</div>
            </div>
            {/* Honeypot: hidden from people, filled in by bots. */}
            <div className="forum-hp" aria-hidden="true">
              <label htmlFor="forum-website">Website</label>
              <input id="forum-website" type="text" tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} />
            </div>
            {error ? <div className="form-error" role="alert">{error}</div> : null}
            <button className="btn-primary forum-submit" type="submit" disabled={sending}>
              {sending ? 'Sending…' : 'Submit Question'}
            </button>
            <p className="forum-notice">
              Your name may be read aloud with your question. Questions submitted to the committee are
              received by a public body and may be subject to disclosure under the Connecticut Freedom
              of Information Act.
            </p>
          </form>
        )}
      </main>
    </>
  );
}
