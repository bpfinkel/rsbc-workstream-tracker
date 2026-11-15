import { useCallback, useEffect, useState } from 'react';
import Head from 'next/head';
import Header from '../components/Header';
import { FORUM_EVENT } from '../lib/forum';

// Committee view of the questions the public submits on /forum. Members read
// them; admins also see email addresses, mark questions answered or dismissed,
// and open or close the public form. Refreshes itself every 20 seconds so new
// questions appear during the meeting without reloading.

const REFRESH_MS = 20000;

const FILTERS = [
  { key: 'new', label: 'New' },
  { key: 'answered', label: 'Answered' },
  { key: 'dismissed', label: 'Dismissed' },
  { key: 'all', label: 'All' }
];

function formatTime(iso) {
  return new Date(iso).toLocaleString('en-US', {
    month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit'
  });
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadCsv(rows, admin) {
  const head = ['Received', 'Name', ...(admin ? ['Email'] : []), 'I am a', 'Question', 'Status'];
  const lines = [head.join(',')].concat(rows.map((q) => [
    formatTime(q.created_at), q.name, ...(admin ? [q.email || ''] : []), q.affiliation || '', q.question, q.status
  ].map(csvCell).join(',')));
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${FORUM_EVENT.date} RSBC - Community Forum Questions.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function ForumQuestionsPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('new');
  const [query, setQuery] = useState('');
  const [large, setLarge] = useState(false);
  const [busy, setBusy] = useState(null);
  const [copied, setCopied] = useState(false);
  const [publicUrl, setPublicUrl] = useState('/forum');

  const load = useCallback(() => {
    return fetch('/api/forum-questions')
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`);
        setData(d);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    setPublicUrl(`${window.location.origin}/forum`);
    load();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  async function setStatus(id, status) {
    setBusy(id);
    try {
      const r = await fetch('/api/forum-questions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Update failed');
      setData((prev) => ({
        ...prev,
        questions: prev.questions.map((q) => (q.id === id ? { ...q, ...d.question } : q))
      }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function toggleOpen() {
    const next = !data.open;
    if (!next && !window.confirm('Close the public question form? Visitors will see that submissions are closed.')) return;
    setBusy('open');
    try {
      const r = await fetch('/api/forum-questions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ open: next })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Update failed');
      setData((prev) => ({ ...prev, open: d.open }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  function copyLink() {
    navigator.clipboard?.writeText(publicUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  }

  const questions = data?.questions || [];
  const counts = {
    new: questions.filter((q) => q.status === 'new').length,
    answered: questions.filter((q) => q.status === 'answered').length,
    dismissed: questions.filter((q) => q.status === 'dismissed').length,
    all: questions.length
  };
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = questions
    .filter((q) => filter === 'all' || q.status === filter)
    .filter((q) => {
      const hay = `${q.name} ${q.affiliation || ''} ${q.question}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });

  return (
    <>
      <Head>
        <title>Riverside School Building Committee — Forum Questions</title>
      </Head>
      <Header active="forum" />

      <main className={'forum-admin' + (large ? ' forum-large' : '')}>
        <div className="forum-bar">
          <div className="forum-bar-info">
            <div className="forum-bar-title">{FORUM_EVENT.title}{FORUM_EVENT.when ? ` · ${FORUM_EVENT.when}` : ''}</div>
            <div className="forum-bar-link">
              Public form:{' '}
              {data ? (
                <span className={'forum-state ' + (data.open ? 'is-open' : 'is-closed')}>{data.open ? 'Open' : 'Closed'}</span>
              ) : null}{' '}
              <a href="/forum" target="_blank" rel="noreferrer">{publicUrl.replace(/^https?:\/\//, '')}</a>
              <button type="button" className="forum-link-btn" onClick={copyLink}>{copied ? 'Copied' : 'Copy link'}</button>
            </div>
          </div>
          <div className="forum-bar-actions">
            <button type="button" className="btn-secondary" onClick={() => setLarge((v) => !v)} aria-pressed={large}>
              {large ? 'Normal text' : 'Large text'}
            </button>
            {questions.length ? (
              <button type="button" className="btn-secondary" onClick={() => downloadCsv(shown, data?.admin)}>Export CSV</button>
            ) : null}
            {data?.admin ? (
              <button type="button" className={data.open ? 'btn-secondary forum-close-btn' : 'btn-primary'} onClick={toggleOpen} disabled={busy === 'open'}>
                {data.open ? 'Close submissions' : 'Reopen submissions'}
              </button>
            ) : null}
          </div>
        </div>

        <div className="forum-filters">
          <div className="pres-chips" role="group" aria-label="Status">
            {FILTERS.map((f) => (
              <button type="button" key={f.key} className={'pres-chip' + (filter === f.key ? ' active' : '')} onClick={() => setFilter(f.key)}>
                {f.label} <span className="forum-chip-count">{counts[f.key]}</span>
              </button>
            ))}
          </div>
          <input
            type="search"
            className="forum-search"
            aria-label="Search questions"
            placeholder="Search questions or names"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />
        </div>

        {error ? <div className="form-error">{error}</div> : null}

        {!data ? null : questions.length === 0 ? (
          <div className="empty">No questions yet. Share the public link above; new questions appear here automatically.</div>
        ) : shown.length === 0 ? (
          <div className="empty">No questions match.</div>
        ) : (
          <div className="forum-list">
            {shown.map((q) => (
              <article key={q.id} className={'card static-card forum-q status-' + q.status}>
                <p className="forum-q-text">{q.question}</p>
                <div className="forum-q-meta">
                  <span className="forum-q-name">{q.name}</span>
                  {q.affiliation ? <span>{q.affiliation}</span> : null}
                  {q.email ? <a href={`mailto:${q.email}`}>{q.email}</a> : null}
                  <span>{formatTime(q.created_at)}</span>
                  {q.status !== 'new' ? <span className={'forum-q-status ' + q.status}>{q.status === 'answered' ? 'Answered' : 'Dismissed'}</span> : null}
                </div>
                {data.admin ? (
                  <div className="forum-q-actions">
                    {q.status === 'new' ? (
                      <>
                        <button type="button" className="btn-primary" disabled={busy === q.id} onClick={() => setStatus(q.id, 'answered')}>Mark answered</button>
                        <button type="button" className="btn-secondary" disabled={busy === q.id} onClick={() => setStatus(q.id, 'dismissed')}>Dismiss</button>
                      </>
                    ) : (
                      <button type="button" className="btn-secondary" disabled={busy === q.id} onClick={() => setStatus(q.id, 'new')}>Move back to New</button>
                    )}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
