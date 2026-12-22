/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as arenas from "../arenas.js";
import type * as http from "../http.js";
import type * as partners_anchor from "../partners/anchor.js";
import type * as partners_assemblyai from "../partners/assemblyai.js";
import type * as partners_llm from "../partners/llm.js";
import type * as partners_photon from "../partners/photon.js";
import type * as partners_supermemory from "../partners/supermemory.js";
import type * as partners_treg from "../partners/treg.js";
import type * as pipeline from "../pipeline.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  arenas: typeof arenas;
  http: typeof http;
  "partners/anchor": typeof partners_anchor;
  "partners/assemblyai": typeof partners_assemblyai;
  "partners/llm": typeof partners_llm;
  "partners/photon": typeof partners_photon;
  "partners/supermemory": typeof partners_supermemory;
  "partners/treg": typeof partners_treg;
  pipeline: typeof pipeline;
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

export declare const components: {};
