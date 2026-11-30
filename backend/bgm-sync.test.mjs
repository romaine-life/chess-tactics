import test from 'node:test';
import assert from 'node:assert/strict';
import { keeps, nextMetadata, titleFromName } from './bgm-sync.mjs';
import { readId3WithRange } from './id3.mjs';

// An ID3v2.3 tag holding the given text frames (ISO-8859-1), then a few bytes of audio.
function mp3(frames) {
  const body = Buffer.concat(Object.entries(frames).map(([id, text]) => {
    const data = Buffer.concat([Buffer.from([0]), Buffer.from(text, 'latin1')]);
    const header = Buffer.alloc(10);
    header.write(id, 0, 'latin1');
    header.writeUInt32BE(data.length, 4);
    return Buffer.concat([header, data]);
  }));
  const size = body.length;
  const header = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f]);
  return Buffer.concat([header, body, Buffer.from([0xff, 0xfb, 0x90, 0x00])]);
}

test('a titled blob is kept unless forced', () => {
  assert.equal(keeps({ title: 'Set by hand' }, false), true);
  assert.equal(keeps({ title: 'Set by hand' }, true), false);
  assert.equal(keeps({ title: '  ' }, false), false);
  assert.equal(keeps({}, false), false);
});

test('metadata comes from the tag, else the name, keeping other keys', () => {
  assert.deepEqual(nextMetadata('01 - march.mp3', { other: 'x', artist: 'old' }, { title: 'March', artist: '', album: 'Suite' }),
    { other: 'x', title: 'March', album: 'Suite' });
  assert.deepEqual(nextMetadata('02_night-watch.mp3', {}, { title: '', artist: 'Band', album: '' }),
    { title: 'Night Watch', artist: 'Band' });
  assert.equal(titleFromName('03.slow_dawn.MP3'), 'Slow Dawn');
});

test('the tag is read through ranged reads', async () => {
  const bytes = mp3({ TIT2: 'March', TPE1: 'Band', TALB: 'Suite' });
  const reads = [];
  const tags = await readId3WithRange(async (offset, count) => { reads.push([offset, count]); return bytes.subarray(offset, offset + count); });
  assert.equal(tags.title, 'March');
  assert.equal(tags.artist, 'Band');
  assert.equal(tags.album, 'Suite');
  assert.deepEqual(reads, [[0, 65536]]);
});
