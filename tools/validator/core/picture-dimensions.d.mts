export interface PictureDimensions {
  width: number;
  height: number;
}

export function readPictureDimensions(bytes: Uint8Array): PictureDimensions | null;
