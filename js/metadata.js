// Lightweight offline ID3v2 + filename metadata parser (zero external dependencies)

function readSyncSafeInt(view, offset) {
  return (
    ((view.getUint8(offset) & 0x7f) << 21) |
    ((view.getUint8(offset + 1) & 0x7f) << 14) |
    ((view.getUint8(offset + 2) & 0x7f) << 7) |
    (view.getUint8(offset + 3) & 0x7f)
  );
}

function decodeText(bytes, encoding) {
  try {
    if (encoding === 1 || encoding === 2) {
      return new TextDecoder('utf-16').decode(bytes).replace(/\0/g, '').trim();
    }
    if (encoding === 3) {
      return new TextDecoder('utf-8').decode(bytes).replace(/\0/g, '').trim();
    }
    return new TextDecoder('latin1').decode(bytes).replace(/\0/g, '').trim();
  } catch {
    return '';
  }
}

function cleanFileName(name) {
  const base = name.replace(/\.[^/.]+$/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const dash = base.split(' - ');
  if (dash.length >= 2) {
    return {
      artist: dash[0].trim() || 'Unknown Artist',
      title: dash.slice(1).join(' - ').trim() || base
    };
  }
  return { title: base || 'Untitled Track', artist: 'Local Audio' };
}

async function parseID3v2(file) {
  const result = {};
  if (file.size < 10) return result;
  const headerBuf = await file.slice(0, 10).arrayBuffer();
  const header = new DataView(headerBuf);
  const magic = String.fromCharCode(header.getUint8(0), header.getUint8(1), header.getUint8(2));
  if (magic !== 'ID3') return result;

  const version = header.getUint8(3);
  if (version < 3 || version > 4) return result;

  const tagSize = readSyncSafeInt(header, 6);
  const readLen = Math.min(tagSize + 10, file.size, 2 * 1024 * 1024);
  const buf = await file.slice(0, readLen).arrayBuffer();
  const view = new DataView(buf);
  const u8 = new Uint8Array(buf);

  let offset = 10;
  while (offset + 10 < readLen) {
    const frameId = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

    const frameSize = version === 4 ? readSyncSafeInt(view, offset + 4) : view.getUint32(offset + 4);
    if (frameSize <= 0 || offset + 10 + frameSize > readLen) break;

    const payload = u8.subarray(offset + 10, offset + 10 + frameSize);
    if (frameId === 'TIT2') result.title = decodeText(payload.subarray(1), payload[0]);
    else if (frameId === 'TPE1') result.artist = decodeText(payload.subarray(1), payload[0]);
    else if (frameId === 'TALB') result.album = decodeText(payload.subarray(1), payload[0]);
    else if (frameId === 'APIC' && !result.coverDataUrl && payload.length > 16) {
      const enc = payload[0];
      let i = 1;
      let mime = '';
      while (i < payload.length && payload[i] !== 0) mime += String.fromCharCode(payload[i++]);
      i += 2; // skip null + picture type
      // skip description
      if (enc === 1 || enc === 2) {
        while (i + 1 < payload.length && !(payload[i] === 0 && payload[i + 1] === 0)) i += 2;
        i += 2;
      } else {
        while (i < payload.length && payload[i] !== 0) i++;
        i += 1;
      }
      if (i < payload.length) {
        const imgBytes = payload.subarray(i);
        const safeMime = mime && mime.startsWith('image/') ? mime : 'image/jpeg';
        const blob = new Blob([imgBytes], { type: safeMime });
        result.coverDataUrl = await new Promise((res) => {
          const reader = new FileReader();
          reader.onload = () => res(reader.result);
          reader.onerror = () => res(null);
          reader.readAsDataURL(blob);
        });
      }
    }

    offset += 10 + frameSize;
  }
  return result;
}

function probeDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    a.preload = 'metadata';
    const done = (val) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(val) ? val : 0);
    };
    a.onloadedmetadata = () => done(a.duration);
    a.onerror = () => done(0);
    setTimeout(() => done(0), 2500);
    a.src = url;
  });
}

export async function extractTrackMetadata(file) {
  const fallback = cleanFileName(file.name);
  let id3 = {};
  try {
    id3 = await parseID3v2(file);
  } catch {
    id3 = {};
  }
  const duration = await probeDuration(file);
  return {
    title: id3.title || fallback.title,
    artist: id3.artist || fallback.artist,
    album: id3.album || 'Offline Collection',
    coverDataUrl: id3.coverDataUrl || null,
    duration
  };
}
