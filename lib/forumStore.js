import { createHash } from 'crypto';
import { getSupabaseAdmin } from './supabase/admin';
import { FORUM_EVENT } from './forum';

// Server-only data access for forum questions (service-role client, so API
// routes only). Tables: forum_questions, portal_settings (key 'forum_open').

const OPEN_KEY = 'forum_open';

export async function getForumOpen() {
  const { data, error } = await getSupabaseAdmin()
    .from('portal_settings')
    .select('value')
    .eq('key', OPEN_KEY)
    .maybeSingle();
  if (error) throw new Error(error.message);
  // No row means nobody has closed it.
  return data ? data.value === true : true;
}

export async function setForumOpen(open, actor) {
  const { error } = await getSupabaseAdmin()
    .from('portal_settings')
    .upsert({ key: OPEN_KEY, value: !!open, updated_at: new Date().toISOString(), updated_by: actor });
  if (error) throw new Error(error.message);
}

// The submitter's IP is never stored, only a salted hash, which is enough to
// spot one address flooding the form.
export function hashIp(ip) {
  const salt = process.env.FORUM_IP_SALT || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return createHash('sha256').update(`${salt}:${ip || 'unknown'}`).digest('hex').slice(0, 32);
}

export async function recentFromIp(ipHash, sinceIso) {
  const { data, error } = await getSupabaseAdmin()
    .from('forum_questions')
    .select('question')
    .eq('ip_hash', ipHash)
    .gte('created_at', sinceIso);
  if (error) throw new Error(error.message);
  return data || [];
}

export async function insertQuestion(row) {
  const { error } = await getSupabaseAdmin()
    .from('forum_questions')
    .insert({ ...row, event_date: FORUM_EVENT.date });
  if (error) throw new Error(error.message);
}

export async function listQuestions() {
  const { data, error } = await getSupabaseAdmin()
    .from('forum_questions')
    .select('id, created_at, name, email, affiliation, question, status, updated_at, updated_by')
    .eq('event_date', FORUM_EVENT.date)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function setQuestionStatus(id, status, actor) {
  const { data, error } = await getSupabaseAdmin()
    .from('forum_questions')
    .update({ status, updated_at: new Date().toISOString(), updated_by: actor })
    .eq('id', id)
    .select('id, status, updated_at, updated_by')
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}
