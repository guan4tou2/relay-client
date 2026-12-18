interface UsageRow {
  id: string;
  time: number;
  up: number;
  down: number;
  ms: number;
}
interface Counts { servers: number; routes: number; rules: number; creds: number }
interface Revision extends Counts { id: string; label: string; at: number; named: boolean }
interface RevisionList { version: number; current: Counts; items: Revision[]; undo?: string; redo?: string }
interface RevisionPreview { version: number; changes: string[]; details?: string[]; current: Counts; target: Counts }
interface WorkspaceApi {
  setMini(on: boolean): Promise<boolean>;
  editorDirty(on: boolean): void;
  resources(): Promise<{cpu:number; memory:number; uptime:number}>;
  usage(): Promise<{ days: number; rows: UsageRow[] }>;
  retainUsage(days: number): Promise<void>;
  history(command: 'list'): Promise<RevisionList>;
  history(command: 'preview', options: { id: string }): Promise<RevisionPreview>;
  history(command: 'save' | 'restore' | 'remove', options: Record<string, unknown>): Promise<RevisionList>;
  batchServers(rows: Array<{id:string; name?:string; group?:string; note?:string}>): Promise<any[]>;
  [legacy: string]: any;
}
interface Window {
  api: WorkspaceApi;
  __boot: Record<string, number>;
}
