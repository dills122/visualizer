import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, RepeatWrapping } from 'three/webgpu';
import { float, texture, uniform, vec2 } from './tsl';
import type { Node } from './tsl';

const ROWS = 256;
const ROWS_PER_SECOND = 60;

/** The last four seconds of some numbers a scene works out for itself, four to a column, for its shaders to look back at. */
export class Past {
  private readonly rows: Uint16Array;
  private readonly map: DataTexture;
  private readonly source: Node;
  private readonly head = uniform(0);
  private written = 0;
  private pending = 0;

  constructor(private readonly columns: number) {
    this.rows = new Uint16Array(columns * ROWS * 4);
    this.map = new DataTexture(this.rows, columns, ROWS, RGBAFormat, HalfFloatType);
    this.map.magFilter = this.map.minFilter = LinearFilter;
    this.map.wrapT = RepeatWrapping;
    this.map.needsUpdate = true;
    this.source = texture(this.map);
  }

  /** What the numbers are now. */
  add(values: ArrayLike<number>, dt: number): void {
    this.pending = Math.min(ROWS, this.pending + dt * ROWS_PER_SECOND);
    while (this.pending >= 1) {
      this.pending -= 1;
      this.written++;
      const row = (this.written % ROWS) * this.columns * 4;
      for (let i = 0; i < this.columns * 4; i++) this.rows[row + i] = DataUtils.toHalfFloat(values[i]);
      this.map.needsUpdate = true;
    }
    this.head.value = (this.written % ROWS) + this.pending;
  }

  /** As if they had been like this all along. */
  fill(values: ArrayLike<number>): void {
    this.add(values, (ROWS + 1) / ROWS_PER_SECOND);
  }

  /** The four numbers of a column as they were `age` seconds ago, up to four. Works in vertex and fragment shaders. */
  at = (column: Node, age: Node): Node => {
    const back = float(age).mul(ROWS_PER_SECOND).clamp(0, ROWS - 4).add(1);
    return this.source.sample(vec2(float(column).add(0.5).div(this.columns), this.head.sub(back).add(0.5).div(ROWS))).level(0);
  };

  dispose(): void {
    this.map.dispose();
  }
}
