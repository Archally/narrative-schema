// SPDX-License-Identifier: Apache-2.0
export type EventDependencyKind = 'cause' | 'necessary_condition' | 'motivation';

export declare const EVENT_DEPENDENCY_KINDS: readonly EventDependencyKind[];
export declare const TYPED_EVENT_DEPENDENCY_MIN_RELEASE: '1.8.11';

export interface NormalizedEventDependency {
  form: 'bare' | 'typed' | 'invalid';
  index: number;
  rawEventRef: unknown;
  eventRef: string | null;
  kind: EventDependencyKind | null;
  isValidShape: boolean;
  refPathSuffix: '' | '.event_ref';
  jsonPathSuffix: '' | '/event_ref';
}

export interface StructuredEventDependency {
  event_ref: string;
  kind: EventDependencyKind | null;
  form: 'bare' | 'typed';
  index: number;
}

export interface TypedEventDependencyReleaseFinding {
  layer: 'structure';
  code: 'release_feature_unsupported';
  severity: 'error';
  file: string;
  path: string;
  pointerLabel: 'knowledge.storyworld';
  section: 'cross';
  message: string;
}

export declare function isEventDependencyKind(value: unknown): value is EventDependencyKind;

export declare function normalizeEventDependencyItem(
  item: unknown,
  index: number,
): NormalizedEventDependency;

export declare function readEventDependencies(
  rawRequiresEvents: unknown,
): NormalizedEventDependency[];

export declare function collectDependencyEndpoints(
  parsed: NormalizedEventDependency[],
  checkRef: (dependency: NormalizedEventDependency) => string | null,
  onDuplicate: (dependency: NormalizedEventDependency, resolved: string) => void,
): string[];

export declare function filterEventDependencySchemaErrors<Error extends {
  instancePath?: string;
  schemaPath: string;
}>(errors: readonly Error[], resource?: string): readonly Error[];

export declare function extractValidEventDependencyRef(item: unknown, allowTyped?: boolean): string | undefined;

export declare function readValidEventDependencyRefs(rawRequiresEvents: unknown, allowTyped?: boolean): string[];

export declare function readStructuredEventDependencies(
  rawRequiresEvents: unknown,
): StructuredEventDependency[];

export declare function releaseSupportsTypedEventDependencies(schemaVersion: unknown): boolean;

export declare function schemaSupportsTypedEventDependencies(storyworldSchema: unknown): boolean;

export declare function isTypedEventDependencySchemaPath(
  pointerLabel: string | undefined,
  path: string,
  storyworldDoc: Record<string, unknown> | undefined,
  schemaSupportsTypedItems: boolean,
): boolean;

export declare function collectTypedEventDependencyReleaseFindings(
  root: { schemaVersion?: unknown } | undefined,
  storyworldDoc: Record<string, unknown> | undefined,
  storyworldFile: string,
): TypedEventDependencyReleaseFinding[];
