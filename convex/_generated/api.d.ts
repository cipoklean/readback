/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as audio from "../audio.js";
import type * as bench from "../bench.js";
import type * as calls from "../calls.js";
import type * as crons from "../crons.js";
import type * as demos from "../demos.js";
import type * as gate from "../gate.js";
import type * as lib_assembly from "../lib/assembly.js";
import type * as lib_check from "../lib/check.js";
import type * as lib_clip from "../lib/clip.js";
import type * as lib_decide from "../lib/decide.js";
import type * as lib_drugs from "../lib/drugs.js";
import type * as lib_fields from "../lib/fields.js";
import type * as lib_numbers from "../lib/numbers.js";
import type * as lib_reply from "../lib/reply.js";
import type * as lib_wording from "../lib/wording.js";
import type * as limits from "../limits.js";
import type * as lines from "../lines.js";
import type * as sentry from "../sentry.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  audio: typeof audio;
  bench: typeof bench;
  calls: typeof calls;
  crons: typeof crons;
  demos: typeof demos;
  gate: typeof gate;
  "lib/assembly": typeof lib_assembly;
  "lib/check": typeof lib_check;
  "lib/clip": typeof lib_clip;
  "lib/decide": typeof lib_decide;
  "lib/drugs": typeof lib_drugs;
  "lib/fields": typeof lib_fields;
  "lib/numbers": typeof lib_numbers;
  "lib/reply": typeof lib_reply;
  "lib/wording": typeof lib_wording;
  limits: typeof limits;
  lines: typeof lines;
  sentry: typeof sentry;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
