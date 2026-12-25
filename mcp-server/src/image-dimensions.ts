export interface ImageDimensions {
  width: number;
  height: number;
}

const PNG_SIGNATURE_HEX = "89504e470d0a1a0a";

/**
 * Reads the pixel size from a PNG or JPEG header without decoding the image.
 * Returns undefined for other formats and for data too damaged to read.
 */
export function readImageDimensions(data: Buffer): ImageDimensions | undefined {
  if (data.length >= 24 && data.toString("hex", 0, 8) === PNG_SIGNATURE_HEX) {
    return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  }

  if (data.length >= 4 && data.readUInt16BE(0) === 0xffd8) {
    return readJpegDimensions(data);
  }

  return undefined;
}

function readJpegDimensions(data: Buffer): ImageDimensions | undefined {
  let offset = 2;

  while (offset + 9 <= data.length) {
    if (data[offset] !== 0xff) {
      return undefined;
    }

    const marker = data[offset + 1];
    if (marker === 0xff) {
      // Fill byte before a marker.
      offset += 1;
      continue;
    }

    // SOF0..SOF15 carry the frame size, except DHT, JPG and DAC, which share the range.
    const isFrameHeader =
      marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrameHeader) {
      return { height: data.readUInt16BE(offset + 5), width: data.readUInt16BE(offset + 7) };
    }

    offset += 2 + data.readUInt16BE(offset + 2);
  }

  return undefined;
}
