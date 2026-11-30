/**
 * Small in-repo validation module. The builder API (string/number/enum/object,
 * min/max/email/uuid, optional, safeParse/parse) intentionally mirrors Zod so
 * the call sites can be migrated to Zod by changing one import once the
 * dependency can be installed.
 */

export interface Issue {
  path: string;
  message: string;
}

type Res<T> = { ok: true; value: T } | { ok: false; issues: Issue[] };

export type SafeParseResult<T> =
  | { success: true; data: T }
  | { success: false; error: ValidationError };

export class ValidationError extends Error {
  issues: Issue[];

  constructor(issues: Issue[]) {
    super(issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join("; "));
    this.name = "ValidationError";
    this.issues = issues;
  }
}

export abstract class Schema<T> {
  abstract run(input: unknown, path: string): Res<T>;

  safeParse(input: unknown): SafeParseResult<T> {
    const res = this.run(input, "");
    if (res.ok) return { success: true, data: res.value };
    return { success: false, error: new ValidationError(res.issues) };
  }

  parse(input: unknown): T {
    const res = this.safeParse(input);
    if (res.success) return res.data;
    throw res.error;
  }

  optional(): Schema<T | undefined> {
    return new OptionalSchema<T>(this);
  }

  /** Missing (undefined/null) input yields the fallback; present input is validated. */
  default(fallback: T): Schema<T> {
    return new DefaultSchema<T>(this, fallback);
  }
}

export type Infer<S> = S extends Schema<infer T> ? T : never;

class OptionalSchema<T> extends Schema<T | undefined> {
  inner: Schema<T>;

  constructor(inner: Schema<T>) {
    super();
    this.inner = inner;
  }

  run(input: unknown, path: string): Res<T | undefined> {
    if (input === undefined || input === null) return { ok: true, value: undefined };
    return this.inner.run(input, path);
  }
}

class DefaultSchema<T> extends Schema<T> {
  inner: Schema<T>;
  fallback: T;

  constructor(inner: Schema<T>, fallback: T) {
    super();
    this.inner = inner;
    this.fallback = fallback;
  }

  run(input: unknown, path: string): Res<T> {
    if (input === undefined || input === null) return { ok: true, value: this.fallback };
    return this.inner.run(input, path);
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class StringSchema extends Schema<string> {
  private doTrim = false;
  private doLowercase = false;
  private minLen: number | undefined = undefined;
  private maxLen: number | undefined = undefined;
  private kind: "email" | "uuid" | undefined = undefined;

  trim(): this {
    this.doTrim = true;
    return this;
  }

  toLowerCase(): this {
    this.doLowercase = true;
    return this;
  }

  min(n: number): this {
    this.minLen = n;
    return this;
  }

  max(n: number): this {
    this.maxLen = n;
    return this;
  }

  email(): this {
    this.kind = "email";
    return this;
  }

  uuid(): this {
    this.kind = "uuid";
    return this;
  }

  run(input: unknown, path: string): Res<string> {
    if (typeof input !== "string") {
      return { ok: false, issues: [{ path, message: "must be a string" }] };
    }
    let value = input;
    if (this.doTrim) value = value.trim();
    if (this.doLowercase) value = value.toLowerCase();
    if (this.minLen !== undefined && value.length < this.minLen) {
      return { ok: false, issues: [{ path, message: `must be at least ${this.minLen} characters` }] };
    }
    if (this.maxLen !== undefined && value.length > this.maxLen) {
      return { ok: false, issues: [{ path, message: `must be at most ${this.maxLen} characters` }] };
    }
    if (this.kind === "email" && !EMAIL_RE.test(value)) {
      return { ok: false, issues: [{ path, message: "must be a valid email address" }] };
    }
    if (this.kind === "uuid" && !UUID_RE.test(value)) {
      return { ok: false, issues: [{ path, message: "must be a valid id" }] };
    }
    return { ok: true, value };
  }
}

class NumberSchema extends Schema<number> {
  private minVal: number | undefined = undefined;
  private maxVal: number | undefined = undefined;
  private intOnly = false;
  private doCoerce = false;

  min(n: number): this {
    this.minVal = n;
    return this;
  }

  max(n: number): this {
    this.maxVal = n;
    return this;
  }

  int(): this {
    this.intOnly = true;
    return this;
  }

  /** Accept numeric strings (for query strings). Empty strings are rejected. */
  coerce(): this {
    this.doCoerce = true;
    return this;
  }

  run(input: unknown, path: string): Res<number> {
    let value: unknown = input;
    if (this.doCoerce && typeof value === "string" && value.trim() !== "") value = Number(value);
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return { ok: false, issues: [{ path, message: "must be a finite number" }] };
    }
    if (this.intOnly && !Number.isInteger(value)) {
      return { ok: false, issues: [{ path, message: "must be an integer" }] };
    }
    if (this.minVal !== undefined && value < this.minVal) {
      return { ok: false, issues: [{ path, message: `must be at least ${this.minVal}` }] };
    }
    if (this.maxVal !== undefined && value > this.maxVal) {
      return { ok: false, issues: [{ path, message: `must be at most ${this.maxVal}` }] };
    }
    return { ok: true, value };
  }
}

class BooleanSchema extends Schema<boolean> {
  private doCoerce = false;

  /** Accept the strings "true" and "false" (for query strings). */
  coerce(): this {
    this.doCoerce = true;
    return this;
  }

  run(input: unknown, path: string): Res<boolean> {
    if (typeof input === "boolean") return { ok: true, value: input };
    if (this.doCoerce && input === "true") return { ok: true, value: true };
    if (this.doCoerce && input === "false") return { ok: true, value: false };
    return { ok: false, issues: [{ path, message: "must be a boolean" }] };
  }
}

class ArraySchema<T> extends Schema<T[]> {
  item: Schema<T>;
  private minLen: number | undefined = undefined;
  private maxLen: number | undefined = undefined;

  constructor(item: Schema<T>) {
    super();
    this.item = item;
  }

  min(n: number): this {
    this.minLen = n;
    return this;
  }

  max(n: number): this {
    this.maxLen = n;
    return this;
  }

  run(input: unknown, path: string): Res<T[]> {
    if (!Array.isArray(input)) return { ok: false, issues: [{ path, message: "must be an array" }] };
    if (this.minLen !== undefined && input.length < this.minLen) {
      return { ok: false, issues: [{ path, message: `must have at least ${this.minLen} items` }] };
    }
    if (this.maxLen !== undefined && input.length > this.maxLen) {
      return { ok: false, issues: [{ path, message: `must have at most ${this.maxLen} items` }] };
    }
    const out: T[] = [];
    const issues: Issue[] = [];
    input.forEach((el, i) => {
      const res = this.item.run(el, `${path}[${i}]`);
      if (res.ok) out.push(res.value);
      else issues.push(...res.issues);
    });
    if (issues.length > 0) return { ok: false, issues };
    return { ok: true, value: out };
  }
}

class EnumSchema<V extends string> extends Schema<V> {
  values: readonly V[];

  constructor(values: readonly V[]) {
    super();
    this.values = values;
  }

  run(input: unknown, path: string): Res<V> {
    const match = this.values.find((v) => v === input);
    if (match === undefined) {
      return { ok: false, issues: [{ path, message: `must be one of: ${this.values.join(", ")}` }] };
    }
    return { ok: true, value: match };
  }
}

class ObjectSchema<S extends Record<string, Schema<unknown>>> extends Schema<{
  [K in keyof S]: Infer<S[K]>;
}> {
  shape: S;

  constructor(shape: S) {
    super();
    this.shape = shape;
  }

  run(input: unknown, path: string): Res<{ [K in keyof S]: Infer<S[K]> }> {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      return { ok: false, issues: [{ path, message: "must be an object" }] };
    }
    const source = input as Record<string, unknown>;
    const issues: Issue[] = [];
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(this.shape)) {
      const childPath = path ? `${path}.${key}` : key;
      const own = Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined;
      const res = this.shape[key].run(own, childPath);
      if (res.ok) {
        if (res.value !== undefined) out[key] = res.value;
      } else {
        issues.push(...res.issues);
      }
    }
    if (issues.length > 0) return { ok: false, issues };
    return { ok: true, value: out as { [K in keyof S]: Infer<S[K]> } };
  }
}

/** Accepts any JSON value. For fields validated afterwards by a domain validator. */
class UnknownSchema extends Schema<unknown> {
  run(input: unknown): Res<unknown> {
    return { ok: true, value: input };
  }
}

export const z = {
  unknown: (): UnknownSchema => new UnknownSchema(),
  string: (): StringSchema => new StringSchema(),
  number: (): NumberSchema => new NumberSchema(),
  boolean: (): BooleanSchema => new BooleanSchema(),
  array: <T>(item: Schema<T>): ArraySchema<T> => new ArraySchema<T>(item),
  enum: <V extends string>(values: readonly V[]): EnumSchema<V> => new EnumSchema<V>(values),
  object: <S extends Record<string, Schema<unknown>>>(shape: S): ObjectSchema<S> =>
    new ObjectSchema<S>(shape),
};
