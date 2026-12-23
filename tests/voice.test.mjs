// Tests for the voice clip helpers and the recorder, with a stand-in microphone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as voice from '../web/js/voice.js';

test('lengths read like a clock', () => {
  assert.equal(voice.clock(7), '0:07'); assert.equal(voice.clock(134.4), '2:14'); assert.equal(voice.clock(3723), '1:02:03');
  assert.equal(voice.clock(59.7), '1:00'); assert.equal(voice.clock(null), '0:00');
});
test('sound files are known by type or name, others are turned away', () => {
  assert.equal(voice.extOf('audio/webm;codecs=opus'), 'webm'); assert.equal(voice.extOf('audio/x-m4a', 'New Recording 4.m4a'), 'm4a');
  assert.equal(voice.extOf('', 'Memo.MP3'), 'mp3'); assert.equal(voice.extOf('image/jpeg', 'mom.jpg'), null); assert.equal(voice.extOf('', 'noending'), null);
  assert.equal(voice.typeOf('m4a'), 'audio/mp4');
});

function fakeMic({ deny, kinds = ['audio/webm;codecs=opus'] } = {}) {
  const track = { stopped: false, stop() { this.stopped = true; } };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => { if (deny) throw Object.assign(new Error('no'), { name: deny }); return { getTracks: () => [track] }; } } } });
  globalThis.MediaRecorder = class { constructor(s, o) { this.o = o; this.state = 'inactive'; fakeMic.last = this; } static isTypeSupported(k) { return kinds.includes(k); }
    start() { this.state = 'recording'; } stop() { this.state = 'inactive'; this.ondataavailable({ data: new Blob(['abc']) }); this.onstop(); } };
  return track;
}
test('a recording gives back its sound and lets go of the microphone', async () => {
  const track = fakeMic(); let told = 0;
  const r = await voice.start({ onStopped: () => told++ });
  assert.equal(voice.live, r); assert.equal(await voice.start(), r);                // a second tap doesn't start another
  const take = await r.stop();
  assert.equal(take.ext, 'webm'); assert.equal(take.blob.size, 3); assert.equal(take.blob.type, 'audio/webm');
  assert.equal(track.stopped, true); assert.equal(voice.live, null); assert.equal(told, 1);
});
test('it picks .m4a where the browser can, since every device plays it', async () => {
  fakeMic({ kinds: ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2'] });
  assert.equal((await (await voice.start()).stop()).ext, 'm4a');
});
test('a microphone pulled out mid-way keeps what was said', async () => {
  fakeMic(); let kept; await voice.start({ onStopped: t => { kept = t; } }); fakeMic.last.stop();
  assert.equal(kept.blob.size, 3); assert.equal(voice.live, null);
});
test('a blocked microphone says what to do', async () => {
  fakeMic({ deny: 'NotAllowedError' }); await assert.rejects(voice.start(), /Allow it for this site/); assert.equal(voice.live, null);
});
