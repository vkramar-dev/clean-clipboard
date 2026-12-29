export const configure = 'kramardev:cc:settings';
export const report = 'kramardev:cc:counts';
export const ready = 'kramardev:cc:ready';
import type { Summary, Mode } from './cleaner.ts';
export type RecordOfCopy = Summary & {
  mode: Mode;
  via: 'selection' | 'write' | 'writeText';
  at: number;
};
