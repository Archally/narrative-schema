// @ts-check
// Browser-safe picture dimension reader: the width and height a picture is displayed at,
// read from its own bytes without decoding pixels. Contains ZERO node:* imports.

/**
 * @typedef {{ width: number, height: number }} PictureDimensions
 */

/**
 * @param {Uint8Array} bytes
 * @param {number} offset
 * @returns {number}
 */
function readUint16BE(bytes, offset) {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

/**
 * @param {Uint8Array} bytes
 * @param {number} offset
 * @returns {number}
 */
function readUint16LE(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

/**
 * @param {Uint8Array} bytes
 * @param {number} offset
 * @returns {number}
 */
function readUint32BE(bytes, offset) {
  return ((bytes[offset] << 24) >>> 0) + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3];
}

/**
 * @param {Uint8Array} bytes
 * @param {number} offset
 * @returns {number}
 */
function readUint24LE(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

/**
 * @param {Uint8Array} bytes
 * @param {number} offset
 * @param {string} text
 * @returns {boolean}
 */
function matchesAscii(bytes, offset, text) {
  if (offset + text.length > bytes.length) {
    return false;
  }
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) {
      return false;
    }
  }
  return true;
}

/**
 * @param {number} width
 * @param {number} height
 * @returns {PictureDimensions | null}
 */
function dimensions(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  return { width, height };
}

/**
 * @param {Uint8Array} bytes
 * @returns {PictureDimensions | null}
 */
function readPng(bytes) {
  if (bytes.length < 24 || !matchesAscii(bytes, 12, 'IHDR')) {
    return null;
  }
  return dimensions(readUint32BE(bytes, 16), readUint32BE(bytes, 20));
}

/**
 * @param {Uint8Array} bytes
 * @returns {PictureDimensions | null}
 */
function readGif(bytes) {
  if (bytes.length < 10) {
    return null;
  }
  return dimensions(readUint16LE(bytes, 6), readUint16LE(bytes, 8));
}

/**
 * Exif orientation (1..8) from an APP1 segment payload, or 1 when absent.
 *
 * @param {Uint8Array} bytes
 * @param {number} start
 * @param {number} end
 * @returns {number}
 */
function readExifOrientation(bytes, start, end) {
  if (!matchesAscii(bytes, start, 'Exif') || bytes[start + 4] !== 0 || bytes[start + 5] !== 0) {
    return 1;
  }
  const tiff = start + 6;
  if (tiff + 8 > end) {
    return 1;
  }
  const littleEndian = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49;
  const read16 = littleEndian ? readUint16LE : readUint16BE;
  /** @param {number} offset */
  const read32 = (offset) => (littleEndian
    ? (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16)) + ((bytes[offset + 3] << 24) >>> 0)
    : readUint32BE(bytes, offset));
  const ifd = tiff + read32(tiff + 4);
  if (ifd + 2 > end) {
    return 1;
  }
  const count = read16(bytes, ifd);
  for (let index = 0; index < count; index += 1) {
    const entry = ifd + 2 + index * 12;
    if (entry + 12 > end) {
      return 1;
    }
    if (read16(bytes, entry) === 0x0112) {
      const value = read16(bytes, entry + 8);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

/**
 * @param {Uint8Array} bytes
 * @returns {PictureDimensions | null}
 */
function readJpeg(bytes) {
  let offset = 2;
  let orientation = 1;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      return null;
    }
    const marker = bytes[offset + 1];
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const length = readUint16BE(bytes, offset + 2);
    const segmentStart = offset + 4;
    const segmentEnd = offset + 2 + length;
    if (length < 2 || segmentEnd > bytes.length) {
      return null;
    }
    if (marker === 0xe1) {
      orientation = readExifOrientation(bytes, segmentStart, segmentEnd);
    }
    const isStartOfFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isStartOfFrame) {
      if (segmentStart + 5 > bytes.length) {
        return null;
      }
      const height = readUint16BE(bytes, segmentStart + 1);
      const width = readUint16BE(bytes, segmentStart + 3);
      if (orientation >= 5) {
        return dimensions(height, width);
      }
      return dimensions(width, height);
    }
    offset = segmentEnd;
  }
  return null;
}

/**
 * @param {Uint8Array} bytes
 * @returns {PictureDimensions | null}
 */
function readWebp(bytes) {
  if (bytes.length < 30 || !matchesAscii(bytes, 0, 'RIFF') || !matchesAscii(bytes, 8, 'WEBP')) {
    return null;
  }
  if (matchesAscii(bytes, 12, 'VP8X')) {
    return dimensions(readUint24LE(bytes, 24) + 1, readUint24LE(bytes, 27) + 1);
  }
  if (matchesAscii(bytes, 12, 'VP8L')) {
    const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
    return dimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (matchesAscii(bytes, 12, 'VP8 ')) {
    return dimensions(readUint16LE(bytes, 26) & 0x3fff, readUint16LE(bytes, 28) & 0x3fff);
  }
  return null;
}

/**
 * @param {string} value
 * @returns {number | null}
 */
function parseSvgLength(value) {
  const match = /^\s*([0-9]*\.?[0-9]+)\s*(px)?\s*$/u.exec(value);
  return match ? Number(match[1]) : null;
}

/**
 * @param {Uint8Array} bytes
 * @returns {PictureDimensions | null}
 */
function readSvg(bytes) {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, Math.min(bytes.length, 65536)));
  const open = /<svg\b[^>]*>/iu.exec(text);
  if (!open) {
    return null;
  }
  const tag = open[0];
  /** @param {string} name */
  const attribute = (name) => {
    const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'iu').exec(tag);
    return match ? (match[2] ?? match[3] ?? '') : undefined;
  };
  const widthText = attribute('width');
  const heightText = attribute('height');
  const width = widthText === undefined ? null : parseSvgLength(widthText);
  const height = heightText === undefined ? null : parseSvgLength(heightText);
  if (width !== null && height !== null) {
    return dimensions(width, height);
  }
  const viewBox = attribute('viewBox');
  if (viewBox !== undefined) {
    const parts = viewBox.trim().split(/[\s,]+/u).map(Number);
    if (parts.length === 4 && parts.every((part) => Number.isFinite(part))) {
      return dimensions(parts[2], parts[3]);
    }
  }
  return null;
}

/**
 * Read the displayed width and height of a PNG, JPEG (honouring Exif orientation), GIF, WebP
 * or SVG picture from its bytes. Returns null when the format is not recognised or its size
 * cannot be read.
 *
 * @param {Uint8Array} bytes
 * @returns {PictureDimensions | null}
 */
export function readPictureDimensions(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4) {
    return null;
  }
  if (bytes[0] === 0x89 && matchesAscii(bytes, 1, 'PNG')) {
    return readPng(bytes);
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    return readJpeg(bytes);
  }
  if (matchesAscii(bytes, 0, 'GIF8')) {
    return readGif(bytes);
  }
  if (matchesAscii(bytes, 0, 'RIFF')) {
    return readWebp(bytes);
  }
  return readSvg(bytes);
}
