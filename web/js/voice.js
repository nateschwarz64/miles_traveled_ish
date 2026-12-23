// Recording someone's voice in the browser. One recording at a time, and it keeps going while you use the rest of the
// app, so you can type their trip while they talk. Nothing here knows about trips: app.js saves the finished file.

// Best first: every browser plays AAC in an .mp4; Firefox only records Opus.
const KINDS = [['audio/mp4;codecs=mp4a.40.2', 'm4a'], ['audio/webm;codecs=opus', 'webm'], ['audio/ogg;codecs=opus', 'ogg'], ['audio/mp4', 'm4a']];
const BITS = 48000;                                   // clear speech, about 20 MB an hour
export const MAX_BYTES = 50 * 1024 * 1024;            // Supabase's limit for one file on the free plan

export const canRecord = () => !!(globalThis.navigator && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && globalThis.MediaRecorder);
/** Seconds as people read them: 0:07, 2:14, 1:02:03 */
export function clock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, two = n => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
/** File ending for a sound file, from its type or its own name; null when it isn't one the app takes */
export function extOf(type = '', name = '') {
  const t = String(type).split(';')[0].toLowerCase(), byType = { 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'webm', 'video/webm': 'webm', 'audio/ogg': 'ogg' }[t];
  if (byType) return byType;
  const e = (String(name).toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1];
  return ['m4a', 'mp3', 'aac', 'wav', 'webm', 'ogg'].includes(e) ? e : null;
}
const TYPES = { m4a: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', wav: 'audio/wav', webm: 'audio/webm', ogg: 'audio/ogg' };
export const typeOf = ext => TYPES[ext] || 'application/octet-stream';

/** The recording in progress: null, or { seconds(), stop() → Promise<{ blob, ext, seconds }> } */
export let live = null;
export async function start({ onStopped } = {}) {
  if (live) return live;
  if (!canRecord()) throw new Error("This browser can't record. Use a phone's voice memo app and add the file instead.");
  let mic;
  try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { throw new Error(e.name === 'NotAllowedError' ? 'The browser blocked the microphone. Allow it for this site, then try again.' : e.name === 'NotFoundError' ? 'No microphone found on this device.' : `Couldn't start the microphone: ${e.message}`); }
  if (live) { mic.getTracks().forEach(t => t.stop()); return live; }     // tapped twice while the browser was asking
  const [mime, ext] = KINDS.find(k => MediaRecorder.isTypeSupported(k[0])) || ['', 'webm'];
  const rec = new MediaRecorder(mic, Object.assign({ audioBitsPerSecond: BITS }, mime ? { mimeType: mime } : {})), parts = [], t0 = Date.now();
  let done, lock = null;
  const finished = new Promise(ok => { done = ok; });
  rec.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
  // also fires when the microphone is unplugged or the browser takes it back, so a take is never lost that way
  rec.onstop = () => {
    mic.getTracks().forEach(t => t.stop()); if (lock) lock.release().catch(() => {});
    live = null; const take = { blob: new Blob(parts, { type: typeOf(ext) }), ext, seconds: Math.round((Date.now() - t0) / 1000) };
    done(take); if (onStopped) onStopped(take);
  };
  // a phone that dims its screen stops recording
  if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { if (live) lock = l; else l.release(); }).catch(() => {});
  rec.start(1000);
  live = { seconds: () => (Date.now() - t0) / 1000, stop() { if (rec.state !== 'inactive') rec.stop(); return finished; } };
  return live;
}
