// vendored from code-kit@0.145.0, src/ts/pure/json-value.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** A value as `JSON.parse` returns it. Its own module so that `json-path` does not pull `chat-history` into a vendor tree. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [k: string]: JsonValue };
