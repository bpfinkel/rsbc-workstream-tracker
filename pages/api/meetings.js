import { loadRsbcMeetings, agendaDetails, publicMeeting } from '../../lib/rsbcMeetings';
import { UNKNOWN_LOCATION } from '../../lib/meetingLocation';
import { RSBC_SOURCE_URL } from '../../lib/rsbcSchedule';

// Read the location — and, since the PDF is already being read, the time —
// straight out of the agenda rather than trusting the schedule table: the
// committee decides virtual vs. in-person meeting by meeting (and when it does
// meet in person the building varies), and the table has shipped at least one
// AM/PM typo the agenda itself got right. The parsing lives in
// lib/meetingLocation.js; the sources and merge live in lib/rsbcMeetings.js.
export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const todayET = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  try {
    const { meetings, nextIndex, lastIndex, sources } = await loadRsbcMeetings();
    const [nextDetails, lastDetails] = await Promise.all([
      agendaDetails(nextIndex >= 0 ? meetings[nextIndex] : null),
      agendaDetails(lastIndex >= 0 ? meetings[lastIndex] : null)
    ]);
    // The agenda's time overrides the table's whenever the agenda states one —
    // it's the more authoritative, meeting-specific document.
    if (nextIndex >= 0 && nextDetails.time) meetings[nextIndex] = { ...meetings[nextIndex], time: nextDetails.time };
    if (lastIndex >= 0 && lastDetails.time) meetings[lastIndex] = { ...meetings[lastIndex], time: lastDetails.time };

    const failed = Object.entries(sources).filter(([, s]) => !s.ok).map(([k, s]) => `${k}: ${s.error}`);
    if (failed.length) console.warn('[meetings] sources unavailable:', failed.join('; '));

    // Only an empty list is worth a banner; one source down is routine now.
    const error = meetings.length ? null : failed.join('; ') || 'No meetings found';
    res.setHeader('Cache-Control', error ? 'no-store' : 's-maxage=1800, stale-while-revalidate=3600');
    return res.status(200).json({
      meetings: meetings.map(publicMeeting),
      nextIndex,
      lastIndex,
      todayET,
      location: nextDetails.location,
      lastLocation: lastDetails.location,
      sources,
      error,
      sourceUrl: RSBC_SOURCE_URL
    });
  } catch (err) {
    return res.status(200).json({ meetings: [], nextIndex: -1, lastIndex: -1, todayET, location: UNKNOWN_LOCATION, lastLocation: UNKNOWN_LOCATION, error: err.message, sourceUrl: RSBC_SOURCE_URL });
  }
}
