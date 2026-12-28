import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, RepeatWrapping } from 'three/webgpu';
import { float, texture, uniform, vec2 } from './tsl';
import type { Node } from './tsl';

const ROWS_PER_SECOND = 60;

/** The last few seconds of some numbers a scene works out for itself, four to a column, for its shaders to look back at. */
export class Past {
  /** How many moments it holds. */
  private readonly count: number;
  private readonly rows: Uint16Array;
  private readonly map: DataTexture;
  private readonly source: Node;
  private readonly head = uniform(0);
  private written = 0;
  private pending = 0;

  /** `seconds` is how far back it reaches. */
  constructor(private readonly columns: number, seconds = 4) {
    this.count = Math.ceil(seconds * ROWS_PER_SECOND) + 16;
    this.rows = new Uint16Array(columns * this.count * 4);
    this.map = new DataTexture(this.rows, columns, this.count, RGBAFormat, HalfFloatType);
    this.map.magFilter = this.map.minFilter = LinearFilter;
    this.map.wrapT = RepeatWrapping;
    this.map.needsUpdate = true;
    this.source = texture(this.map);
  }

  /** What the numbers are now. */
  add(values: ArrayLike<number>, dt: number): void {
    this.pending = Math.min(this.count, this.pending + dt * ROWS_PER_SECOND);
    while (this.pending >= 1) {
      this.pending -= 1;
      this.written++;
      const row = (this.written % this.count) * this.columns * 4;
      for (let i = 0; i < this.columns * 4; i++) this.rows[row + i] = DataUtils.toHalfFloat(values[i]);
      this.map.needsUpdate = true;
    }
    this.head.value = (this.written % this.count) + this.pending;
  }

  /** As if they had been like this all along. */
  fill(values: ArrayLike<number>): void {
    this.add(values, (this.count + 1) / ROWS_PER_SECOND);
  }

  /** The four numbers of a column as they were `age` seconds ago. Works in vertex and fragment shaders. */
  at = (column: Node, age: Node): Node => {
    const back = float(age).mul(ROWS_PER_SECOND).clamp(0, this.count - 4).add(1);
    return this.source.sample(vec2(float(column).add(0.5).div(this.columns), this.head.sub(back).add(0.5).div(this.count))).level(0);
  };

  dispose(): void {
    this.map.dispose();
  }
}
