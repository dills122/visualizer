/** Files are read a little at a time, since what is wanted is usually close together. */
const WINDOW = 4096;
const MOST_READ = 4 * 2 ** 20;
const MOST_STEPS = 10_000;

/** A part of a file: from a byte up to, but not including, another. */
export interface Span { from: number; to: number }

/**
 * Reads small pieces of a file that may be huge, damaged or made to do harm. A piece comes whole or not at all: null
 * means that the file does not have it, that it cannot be read, or that enough has been read already. So a loop that
 * stops at null always stops, and no size found in a file can ask for more memory than this allows.
 */
export class Pieces {
  private window = new Uint8Array(0);
  private start = 0;
  private read = 0;
  private steps = 0;

  constructor(readonly file: Blob) {}

  async at(from: number, length: number): Promise<Uint8Array<ArrayBuffer> | null> {
    if (++this.steps > MOST_STEPS || !(from >= 0 && length >= 0 && from + length <= this.file.size)) return null;
    if (from < this.start || from + length > this.start + this.window.length) {
      const size = Math.max(length, WINDOW);
      if (this.read + size > MOST_READ) return null;
      this.read += size;
      try {
        this.window = new Uint8Array(await this.file.slice(from, from + size).arrayBuffer());
      } catch {
        return null; // moved or deleted since it was chosen
      }
      this.start = from;
    }
    const piece = this.window.subarray(from - this.start, from - this.start + length);
    return piece.length === length ? piece : null;
  }
}

/** Numbers of up to 32 bits, which JavaScript's own shifts would turn negative. */
export const big = (bytes: Uint8Array, at = 0, size = 4): number =>
  bytes.subarray(at, at + size).reduce((n, byte) => n * 256 + byte, 0);
export const little = (bytes: Uint8Array, at = 0): number =>
  bytes.subarray(at, at + 4).reduceRight((n, byte) => n * 256 + byte, 0);
/** The short names that file formats give their parts. */
export const label = (bytes: Uint8Array, at = 0, size = 4): string => String.fromCharCode(...bytes.subarray(at, at + size));
