export interface ImageDimensions {
    width: number;
    height: number;
}
/**
 * Reads the pixel size from a PNG or JPEG header without decoding the image.
 * Returns undefined for other formats and for data too damaged to read.
 */
export declare function readImageDimensions(data: Buffer): ImageDimensions | undefined;
