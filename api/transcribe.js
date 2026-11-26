// Video Studio subtitles — POST the talk's sound: a 16 kHz mono WAV made in the
// browser, or (phones that can't decode the video) a short recording, with its
// type in X-Audio-Type (audio/mp4 or audio/webm)
//                        → { language, words: [{ text, start, end }] }
//
// The agent's browser extracts the sound of their talking video, so only a few
// MB come here, never the video. This function checks that the caller is a
// signed-in, active studio agent, then asks ElevenLabs Scribe for a transcript
// with word timings. Arabic is written as spoken (dialect, Arabic script);
// English and French words stay in Latin letters.
//
// Environment (Vercel → Settings → Environment Variables, server only):
//   ELEVENLABS_API_KEY  required; without it the studio says subtitles are not set up
//   SCRIBE_MODEL        optional, default scribe_v2 (falls back to scribe_v1 if refused)
//
// CommonJS on purpose, like api/chat.js.

const SUPABASE_URL  = process.env.SUPABASE_URL || 'https://ikbwslamhyimdcduojuv.supabase.co';
const SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlrYndzbGFtaHlpbWRjZHVvanV2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY2ODk5NTUsImV4cCI6MjA5MjI2NTk1NX0.KjzD0FJw0rjkAtU7uGmNcFdQv0Fz4S8MbqMOb3vN8r0';
const SCRIBE_URL    = 'https://api.elevenlabs.io/v1/speech-to-text';
const MODEL         = process.env.SCRIBE_MODEL || 'scribe_v2';
const MAX_BYTES     = 4400000;   // Vercel caps request bodies at 4.5 MB

function send(res, code, body) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  if (req.body && Buffer.isBuffer(req.body)) return req.body;
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BYTES) throw Object.assign(new Error('too large'), { code: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

// The caller must be a signed-in user with an active row in vs_agents.
// Their own token is used, so row-level security decides what they can see.
async function agentFor(token) {
  const h = { apikey: SUPABASE_ANON, Authorization: `Bearer ${token}` };
  const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: h });
  if (!u.ok) return null;
  const user = await u.json();
  if (!user || !user.id) return null;
  const a = await fetch(`${SUPABASE_URL}/rest/v1/vs_agents?select=active&user_id=eq.${encodeURIComponent(user.id)}`, { headers: h });
  if (!a.ok) return null;
  const rows = await a.json();
  return Array.isArray(rows) && rows[0] && rows[0].active ? user : null;
}

const TYPES = { 'audio/wav': 'wav', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3' };

async function scribe(audio, type, model, key) {
  const fd = new FormData();
  fd.append('model_id', model);
  fd.append('file', new Blob([audio], { type }), 'talk.' + TYPES[type]);
  fd.append('timestamps_granularity', 'word');
  fd.append('tag_audio_events', 'false');
  fd.append('diarize', 'false');
  return fetch(SCRIBE_URL, { method: 'POST', headers: { 'xi-api-key': key }, body: fd });
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(res, 405, { error: 'Use POST.' }); }

  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return send(res, 503, { error: 'Subtitles are not set up yet. Ask Elevate admin to add the ElevenLabs key.' });

  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return send(res, 401, { error: 'Sign in again to get subtitles.' });

  let user;
  try { user = await agentFor(token); }
  catch (e) { console.warn('[transcribe] auth check failed:', e.message); return send(res, 502, { error: 'Could not check your account. Try again.' }); }
  if (!user) return send(res, 401, { error: 'Sign in again to get subtitles.' });

  let audio;
  try { audio = await readBody(req); }
  catch (e) { return send(res, e.code === 413 ? 413 : 400, { error: e.code === 413 ? 'This video is too long for subtitles.' : 'Could not read the audio.' }); }
  const isWav = audio.toString('ascii', 0, 4) === 'RIFF';
  const type = isWav ? 'audio/wav' : String(req.headers['x-audio-type'] || '').split(';')[0].trim().toLowerCase();
  if (audio.length < 1000 || audio.length > MAX_BYTES || !TYPES[type]) {
    return send(res, 400, { error: audio.length > MAX_BYTES ? 'This video is too long for subtitles.' : 'Could not read the audio.' });
  }

  try {
    let r = await scribe(audio, type, MODEL, key);
    // an unknown or retired model id: try the previous model once
    if (!r.ok && r.status >= 400 && r.status < 500 && r.status !== 401 && MODEL !== 'scribe_v1') {
      const why = await r.text();
      if (/model/i.test(why)) r = await scribe(audio, type, 'scribe_v1', key);
      else r = { ok: false, status: r.status, text: async () => why };
    }
    if (!r.ok) {
      const why = (await r.text()).slice(0, 300);
      console.warn('[transcribe] scribe failed:', r.status, why);
      const msg = r.status === 401 ? 'The ElevenLabs key is not valid. Ask Elevate admin to check it.'
        : r.status === 429 ? 'Subtitles are busy right now. Try again in a minute.'
        : /quota|credit/i.test(why) ? 'The ElevenLabs account is out of credits. Ask Elevate admin.'
        : 'Subtitles failed. Try again.';
      return send(res, 502, { error: msg });
    }
    const j = await r.json();
    const words = (j.words || [])
      .filter(w => w && w.type === 'word' && String(w.text || '').trim())
      .map(w => ({ text: String(w.text).trim(), start: Math.round(w.start * 100) / 100, end: Math.round(w.end * 100) / 100 }));
    console.log('[transcribe] ok', user.id, j.language_code, words.length, 'words');
    return send(res, 200, { language: j.language_code || null, words });
  } catch (e) {
    console.warn('[transcribe] error:', e.message);
    return send(res, 502, { error: 'Subtitles failed. Try again.' });
  }
};
