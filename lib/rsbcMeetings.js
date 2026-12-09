import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import { listAll, downloadFile } from './googleDrive';
import { parseRsbcMeetings, RSBC_SOURCE_URL } from './rsbcSchedule';
import { icalToEvents } from './publicMeetings';
import { parseAgendaLocation, parseAgendaTime, UNKNOWN_LOCATION } from './meetingLocation';
import {
  AGENDAS_FOLDER_ID,
  MINUTES_FOLDER_ID,
  buildDriveMeetings,
  mergeMeetings,
  isCommitteeMeeting,
  parseTownAgendaLink
} from './rsbcDriveSchedule';

// The committee's meeting list, shared by pages/api/meetings.js (Meetings page
// and Home) and pages/api/public-meetings.js (Public Board Calendar). Three
// sources are read in parallel and merged by date, so losing any one of them
// no longer empties the page. In order of authority:
//   1. greenwichschools.org's posted schedule table (public links). Behind a
//      Cloudflare challenge since December 2026; kept in case it reopens.
//   2. The town's CivicPlus calendar for the committee (catID 98): announced
//      meetings, and the posted agenda linked on each event's page. The only
//      source of agendas for meetings today or later.
//   3. The committee's Drive filing (Agendas, Meeting Minutes): past meetings
//      the public sources no longer list, and minutes.

const UA = 'Mozilla/5.0 (RSBC Committee Member Portal)';
const TOWN_BASE = 'https://www.greenwichct.gov';
const TOWN_RSBC_ICAL = `${TOWN_BASE}/common/modules/iCalendar/iCalendar.aspx?catID=98&feed=calendar`;
const FETCH_TIMEOUT_MS = 8000;

async function fetchSite() {
  const res = await fetch(RSBC_SOURCE_URL, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`Committee website returned ${res.status}`);
  const meetings = parseRsbcMeetings(await res.text());
  if (!meetings.length) throw new Error('Could not read any meetings from the committee website');
  return meetings;
}

const FOLDER_MIME = 'application/vnd.google-apps.folder';

async function listSubfolders(parentId) {
  return listAll({
    q: `'${parentId}' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`,
    fields: 'nextPageToken, files(id, name)'
  });
}

// One files.list per batch of folders instead of one per meeting.
async function listFilesIn(folderIds) {
  const byFolder = new Map();
  const BATCH = 25;
  const batches = [];
  for (let i = 0; i < folderIds.length; i += BATCH) batches.push(folderIds.slice(i, i + BATCH));
  const results = await Promise.all(
    batches.map((ids) =>
      listAll({
        q: `(${ids.map((id) => `'${id}' in parents`).join(' or ')}) and mimeType != '${FOLDER_MIME}' and trashed = false`,
        fields: 'nextPageToken, files(id, name, mimeType, modifiedTime, webViewLink, parents)'
      })
    )
  );
  for (const file of results.flat()) {
    for (const parent of file.parents || []) {
      if (!byFolder.has(parent)) byFolder.set(parent, []);
      byFolder.get(parent).push(file);
    }
  }
  return byFolder;
}

async function fetchDrive(todayET) {
  const [agendaFolders, minutesFolders] = await Promise.all([
    listSubfolders(AGENDAS_FOLDER_ID),
    listSubfolders(MINUTES_FOLDER_ID)
  ]);
  const filesByFolder = await listFilesIn([...agendaFolders, ...minutesFolders].map((f) => f.id));
  const meetings = buildDriveMeetings({ agendaFolders, minutesFolders, filesByFolder, todayET });
  if (!meetings.length) throw new Error('No agendas found in the Drive Agendas folder');
  return meetings;
}

async function fetchTown() {
  const res = await fetch(TOWN_RSBC_ICAL, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`Town calendar returned ${res.status}`);
  const events = icalToEvents(await res.text(), {
    board: 'rsbc',
    primaryPattern: /building committee meeting/i,
    primaryChip: 'RSBC',
    townBase: TOWN_BASE
  }).filter(isCommitteeMeeting);
  // The feed carries only current and upcoming meetings, so this is a handful
  // of page reads. A failed read just leaves that meeting on its Drive link.
  return Promise.all(
    events.map(async (e) => {
      if (!e.url) return e;
      try {
        const page = await fetch(e.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
        return page.ok ? { ...e, agendaUrl: parseTownAgendaLink(await page.text()) } : e;
      } catch (err) {
        return e;
      }
    })
  );
}

async function settle(promise) {
  try {
    return { ok: true, value: await promise, error: null };
  } catch (err) {
    return { ok: false, value: [], error: err.message };
  }
}

export async function loadRsbcMeetings() {
  const todayET = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const [site, drive, town] = await Promise.all([settle(fetchSite()), settle(fetchDrive(todayET)), settle(fetchTown())]);
  const meetings = mergeMeetings({ site: site.value, drive: drive.value, town: town.value });
  const nextIndex = meetings.findIndex((m) => m.date >= todayET);
  const lastIndex = nextIndex === -1 ? meetings.length - 1 : nextIndex - 1;
  return {
    meetings,
    nextIndex,
    lastIndex,
    todayET,
    sources: {
      site: { ok: site.ok, error: site.error },
      drive: { ok: drive.ok, error: drive.error },
      town: { ok: town.ok, error: town.error }
    }
  };
}

// Location and time straight out of a meeting's agenda: the posted copy when
// there is one, so the card matches what the public sees; the Drive file only
// when the posted copy can't be read (the district site is blocked) or the
// meeting is past and listed only in Drive.
// With no readable agenda, the town calendar's "Virtual Via Zoom Only" still
// says how to attend.
export async function agendaDetails(meeting) {
  const details = await readAgenda(meeting);
  if (meeting && meeting.townVirtual && details.location.mode === 'unknown') {
    return { ...details, location: { mode: 'virtual', venue: null, address: null } };
  }
  return details;
}

async function fetchPdf(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) return null;
  const type = res.headers.get('content-type') || '';
  if (!/pdf|octet-stream/i.test(type)) return null;
  return Buffer.from(await res.arrayBuffer());
}

async function readAgenda(meeting) {
  const empty = { location: UNKNOWN_LOCATION, time: null };
  if (!meeting) return empty;
  let buf = null;
  const posted = meeting.agendaUrl && !/^https:\/\/drive\.google\.com\//.test(meeting.agendaUrl);
  if (posted) {
    try { buf = await fetchPdf(meeting.agendaUrl); } catch (err) { buf = null; }
  }
  if (!buf && meeting.agendaFileId) {
    try { buf = await downloadFile(meeting.agendaFileId); } catch (err) { buf = null; }
  }
  if (!buf) return empty;
  try {
    const { text } = await pdfParse(buf);
    return { location: parseAgendaLocation(text), time: parseAgendaTime(text) };
  } catch (err) {
    return empty;
  }
}

// Strip server-only fields before a meeting goes to the browser.
export function publicMeeting(m) {
  const { agendaFileId, townVirtual, ...rest } = m;
  return rest;
}
