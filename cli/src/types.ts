export type TargetId = 'claude' | 'cursor' | 'codex';
export type HomeLabel = 'linux' | 'windows' | 'native' | 'project';
export type Scope = 'global' | 'project';
export type Visibility = 'private' | 'public';

export interface Home {
  label: HomeLabel;
  path: string;
}

import type { Manifest } from './manifest.js';

export interface Skill {
  name: string;
  category: string;
  dir: string;
  description: string;
  version: string | null;
  visibility: Visibility | null;
  issues: string[];
  warnings: string[];
  manifest: Manifest;
  /** Usa algum placeholder {{AC_*}} (precisa de proteção contra commit em pasta de projeto). */
  usesVariables: boolean;
}

export interface LockEntry {
  skill: string;
  target: TargetId;
  home: HomeLabel;
  dir: string;
  version: string | null;
  hash: string;
  commit: string | null;
  dirty: boolean;
  installedAt: string;
  scope: Scope;
  /** Raiz do projeto (realpath) quando scope = project. */
  projectRoot: string | null;
}

export interface Lock {
  version: 2;
  installs: LockEntry[];
}

export type Status = 'installed' | 'updated' | 'up-to-date' | 'skipped' | 'removed' | 'error';

export interface Result {
  skill: string;
  target: TargetId;
  home: HomeLabel;
  dir: string;
  status: Status;
  message?: string;
}
