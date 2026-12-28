/**
 * A clock for shaders that turns round when it reaches `limit` and runs back to zero, and so on for ever. A number that
 * grew without end would lose its fine steps after some hours, and one that started again would make the picture jump.
 */
export class Tide {
  private at = 0;
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = limit;
  }

  move(by: number): number {
    this.at = (this.at + by) % (this.limit * 2);
    return this.at <= this.limit ? this.at : this.limit * 2 - this.at;
  }
}
