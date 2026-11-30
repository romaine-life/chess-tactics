// Mirror each BGM track's ID3 tag onto its blob as metadata (title/artist/album), which
// the backend lists to build /api/bgm (docs/bgm-audio.md).
//
// The container is the soundtrack's single source of truth: tracks are added and removed
// there directly. This seeds a new track's titles from its mp3 tag; it never overwrites a
// title already set (a hand edit in the portal stays) unless --force is given, so it runs
// on a schedule: the chart's bgm-sync CronJob, under its own workload identity, which may
// read and write the container's blobs but not delete them (tofu/storage.tf).
//
// Usage:
//   node backend/bgm-sync.mjs [--force] [--dry-run]
// The container is BGM_CONTAINER_URL, the same locator the backend lists (k8s/values.yaml
// bgm.containerUrl). Auth is DefaultAzureCredential: the pod's workload identity in the
// cluster, `az login` locally.
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { BlobServiceClient } from '@azure/storage-blob';
import { DefaultAzureCredential } from '@azure/identity';
import logModule from './log.js';
import { readId3WithRange } from './id3.mjs';

const { log, errorText } = logModule;

// Same readable fallback the backend uses (server.js: bgmTitleFromName).
export function titleFromName(file) {
  const base = String(file).replace(/\.mp3$/i, '').replace(/^\d+\s*[-._\s]\s*/, '');
  const words = base.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return words.replace(/\S+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1)) || String(file);
}

// Whether a blob's metadata is left alone: it already has a title and this isn't a forced run.
export function keeps(existing, force) {
  return !force && Boolean(existing?.title && existing.title.trim());
}

// The metadata a blob gets from its tag: its other keys kept, title from the tag or its name,
// artist and album from the tag or removed.
export function nextMetadata(name, existing, tags) {
  const next = { ...existing, title: tags.title || titleFromName(name) };
  if (tags.artist) next.artist = tags.artist; else delete next.artist;
  if (tags.album) next.album = tags.album; else delete next.album;
  return next;
}

async function main(argv) {
  const force = argv.includes('--force');
  const dryRun = argv.includes('--dry-run');
  const containerUrl = (process.env.BGM_CONTAINER_URL || '').replace(/\/+$/, '');
  if (!containerUrl) throw new Error('BGM_CONTAINER_URL is not set: it names the private BGM container (k8s/values.yaml bgm.containerUrl)');
  const url = new URL(containerUrl);
  const service = new BlobServiceClient(`${url.protocol}//${url.host}`, new DefaultAzureCredential());
  const container = service.getContainerClient(url.pathname.replace(/^\/+/, ''));

  let set = 0; let kept = 0; let failed = 0; let total = 0;
  for await (const blob of container.listBlobsFlat({ includeMetadata: true })) {
    if (!/\.mp3$/i.test(blob.name)) continue;
    total += 1;
    const existing = blob.metadata || {};
    if (keeps(existing, force)) { kept += 1; continue; }
    const blobClient = container.getBlobClient(blob.name);
    const tags = await readId3WithRange(async (offset, count) => {
      const response = await blobClient.download(offset, count);
      const chunks = [];
      for await (const chunk of response.readableStreamBody) chunks.push(Buffer.from(chunk));
      return Buffer.concat(chunks);
    });
    const next = nextMetadata(blob.name, existing, tags);
    const fields = { blob: blob.name, title: next.title, artist: next.artist, album: next.album };
    if (dryRun) { log.info('would set track metadata', fields); set += 1; continue; }
    try {
      await container.getBlockBlobClient(blob.name).setMetadata(next);
      log.info('set track metadata', fields);
      set += 1;
    } catch (error) {
      // Azure metadata values must be ASCII; a non-ASCII title fails here and the track
      // falls back to its filename until its metadata is set by hand.
      log.warn('track metadata not set', { blob: blob.name, error: errorText(error, { stack: false }) });
      failed += 1;
    }
  }
  log.info(dryRun ? 'bgm metadata dry run done' : 'bgm metadata sync done', { set, kept, failed, total, force });
  if (failed) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    log.error('bgm metadata sync failed', { error: errorText(error) });
    process.exitCode = 1;
  });
}
