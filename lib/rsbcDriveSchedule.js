// Pure helpers that turn the committee's own Drive filing into a meeting list:
// RSBC/Agendas/<YYYY.MM.DD>/RSBC Agenda MM-DD-YY - Final.pdf and
// RSBC/Meeting Minutes/<YYYY.MM.DD>/RSBC Meeting Minutes MM-DD-YY.pdf.
// greenwichschools.org started answering server requests with a Cloudflare
// challenge (HTTP 403) in December 2026, which emptied the Meetings page. The
// Drive folders are where every agenda and set of minutes is filed before it
// goes to the district, so they make a dependable second source.
// No Node-only dependencies, so these can be tested against plain fixtures.

export const AGENDAS_FOLDER_ID = '14n-_lT7kPPyaGxtXH5kDjWzdF-H80rIh';
export const MINUTES_FOLDER_ID = '1_vp6quxsw04_cCR-ObvKPBcoPPTJKvjv';

// "2026.12.09", "2026-05-26", and the one combined folder
// "2026.03.25 and 2026.03.27" all name their meeting dates.
export function folderDates(name) {
  const dates = [];
  const re = /(\d{4})[.-](\d{2})[.-](\d{2})/g;
  let m;
  while ((m = re.exec(String(name || '')))) dates.push(`${m[1]}-${m[2]}-${m[3]}`);
  return dates;
}

// School years run July through June, matching the district's
// "2026-2027 Meetings" tables.
export function schoolYearFor(isoDate) {
  const [y, m] = isoDate.split('-').map(Number);
  return m >= 7 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

const isPdf = (f) => f.mimeType === 'application/pdf' || /\.pdf$/i.test(f.name || '');
const isDraft = (name) => /\b(draft|prelim)/i.test(name);
const newestFirst = (a, b) => String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || ''));

// In a folder holding two meetings, each file names its own date ("03-25-26").
function fileMatchesDate(name, isoDate) {
  const [, mm, dd] = isoDate.split('-');
  return new RegExp(`(^|\\D)${mm}[-.]${dd}([-.]|\\D|$)`).test(name);
}

function pickFile(files, isoDate, multiDate, kindRe) {
  const candidates = files
    .filter((f) => isPdf(f) && kindRe.test(f.name) && !isDraft(f.name))
    .filter((f) => !multiDate || fileMatchesDate(f.name, isoDate))
    .sort(newestFirst);
  return candidates[0] || null;
}

const AGENDA_RE = /agenda/i;
const MINUTES_RE = /minutes/i;

// agendaFolders / minutesFolders: [{ id, name }] (the dated subfolders).
// filesByFolder: Map(folderId -> [{ id, name, mimeType, modifiedTime, webViewLink }]).
// A dated agenda folder counts as a meeting once it holds a final agenda PDF,
// or, for a meeting still ahead, as soon as the folder exists.
// For a meeting today or later, Drive supplies the date only, never the
// agenda: a "Final" can sit in Drive before it is posted to the town calendar
// (posting is manual), and the portal must show only what the town has posted.
// Upcoming agendas come from the town calendar (or the district site) alone.
export function buildDriveMeetings({ agendaFolders = [], minutesFolders = [], filesByFolder, todayET }) {
  const byDate = new Map();
  const ensure = (date) => {
    if (!byDate.has(date)) {
      byDate.set(date, {
        date,
        time: null,
        noticeUrl: null,
        agendaUrl: null,
        agendaFileId: null,
        minutesUrl: null,
        schoolYear: schoolYearFor(date),
        source: 'drive'
      });
    }
    return byDate.get(date);
  };

  for (const folder of agendaFolders) {
    const dates = folderDates(folder.name);
    const files = filesByFolder.get(folder.id) || [];
    for (const date of dates) {
      const upcoming = !!todayET && date >= todayET;
      const agenda = upcoming ? null : pickFile(files, date, dates.length > 1, AGENDA_RE);
      if (!agenda && !upcoming) continue;
      const m = ensure(date);
      if (agenda) {
        m.agendaUrl = agenda.webViewLink;
        m.agendaFileId = agenda.id;
      }
    }
  }

  for (const folder of minutesFolders) {
    const dates = folderDates(folder.name);
    const files = filesByFolder.get(folder.id) || [];
    for (const date of dates) {
      const minutes = pickFile(files, date, dates.length > 1, MINUTES_RE);
      // Minutes prove a meeting took place even when its agenda was never
      // filed in Drive (January 14 and June 17, 2026).
      if (minutes) ensure(date).minutesUrl = minutes.webViewLink;
    }
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

// Combine the district's posted schedule (when it can be read), the town
// calendar and the Drive filing into one list by date, in that order of
// authority. The district's and the town's posted agendas win; Drive fills in
// past meetings the public sources no longer list (the town feed carries only
// current and upcoming meetings) and minutes.
export function mergeMeetings({ site = [], drive = [], town = [] }) {
  const byDate = new Map();
  for (const m of site) byDate.set(m.date, { ...m, agendaFileId: null, source: 'site' });

  for (const d of drive) {
    const existing = byDate.get(d.date);
    if (!existing) {
      byDate.set(d.date, { ...d });
      continue;
    }
    if (!existing.agendaUrl && d.agendaUrl) {
      existing.agendaUrl = d.agendaUrl;
      existing.agendaFileId = d.agendaFileId;
    }
    if (!existing.agendaFileId) existing.agendaFileId = d.agendaFileId;
    if (!existing.minutesUrl && d.minutesUrl) existing.minutesUrl = d.minutesUrl;
  }

  for (const t of town) {
    const townVirtual = t.format === 'Virtual via Zoom' || /virtual|zoom/i.test(t.location || '');
    const existing = byDate.get(t.date);
    if (existing) {
      if (!existing.time && t.time) existing.time = t.time;
      if (townVirtual) existing.townVirtual = true;
      // The town's posted copy outranks Drive. Time and location are then
      // read from that posted PDF too; the Drive file is only a fallback if
      // the town's file can't be fetched.
      const siteLink = existing.source === 'site' && existing.agendaUrl;
      if (t.agendaUrl && !siteLink) existing.agendaUrl = t.agendaUrl;
      continue;
    }
    byDate.set(t.date, {
      date: t.date,
      time: t.time || null,
      noticeUrl: t.url || null,
      agendaUrl: t.agendaUrl || null,
      agendaFileId: null,
      minutesUrl: null,
      schoolYear: schoolYearFor(t.date),
      source: 'town',
      townVirtual
    });
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

// Each town calendar event page (Calendar.aspx?EID=<id>) carries a
// "Download Agenda" link once the agenda is posted, pointing at the PDF on
// the district's file host (resources.finalsite.net), which servers can reach.
export function parseTownAgendaLink(html) {
  const m = String(html || '').match(/<a\b[^>]*class="agendaDownload"[^>]*>/i);
  if (!m) return null;
  const href = m[0].match(/href="([^"]+)"/i);
  return href ? href[1].replace(/&amp;/g, '&') : null;
}

// The town's committee calendar also lists events that are not committee
// meetings (the December 9, 2026 Community Forum, for one).
export function isCommitteeMeeting(event) {
  return /building committee meeting/i.test(event.title || '');
}
