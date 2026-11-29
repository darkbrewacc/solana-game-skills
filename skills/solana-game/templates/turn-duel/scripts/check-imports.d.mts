export interface ImportCheckResult {
  readonly ok: boolean;
  readonly filesChecked: number;
  readonly problems: string[];
}
export function checkImports(root?: string): ImportCheckResult;
export function importsOf(text: string): Array<{ spec: string; line: number }>;
