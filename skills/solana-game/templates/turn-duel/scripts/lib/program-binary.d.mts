/** Which program binary to load and why. */
export interface ProgramBinary {
  readonly path: string;
  readonly source: 'target' | 'prebuilt';
  /** Plain-English warnings, such as a build that is older than the source. */
  readonly notes: string[];
}

export function findProgramBinary(root: string): ProgramBinary;
export function sourceSha256(root: string): string;
export function sha256File(file: string): string;
