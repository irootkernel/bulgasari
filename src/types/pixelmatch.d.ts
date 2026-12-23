declare module "pixelmatch" {
  export interface PixelmatchOptions {
    readonly threshold?: number;
    readonly includeAA?: boolean;
    readonly alpha?: number;
    readonly aaColor?: [number, number, number];
    readonly diffColor?: [number, number, number];
    readonly diffColorAlt?: [number, number, number];
    readonly diffMask?: boolean;
  }

  export default function pixelmatch(
    img1: Uint8Array | Buffer,
    img2: Uint8Array | Buffer,
    output: Uint8Array | Buffer | null,
    width: number,
    height: number,
    options?: PixelmatchOptions,
  ): number;
}
