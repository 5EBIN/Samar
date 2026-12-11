// Types over both allow-lists, for tools. A tool names an engine; the client routes it to the worker or the main thread.
import type { EngineId, EngineInput, EngineOutput } from './index';
import type { DomEngineId, DomEngineInput, DomEngineOutput } from './dom';

export type AnyEngineId = EngineId | DomEngineId;
export type AnyInput<K extends AnyEngineId> = K extends EngineId ? EngineInput<K> : K extends DomEngineId ? DomEngineInput<K> : never;
export type AnyOutput<K extends AnyEngineId> = K extends EngineId ? EngineOutput<K> : K extends DomEngineId ? DomEngineOutput<K> : never;
