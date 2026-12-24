/**
 * Takes the place of runtime/agent in a browser build, so that players do not get its controls.
 * `node scripts/build-browser.mjs --debug` keeps the real one.
 */
const absent = (name: string) => (): never => {
  throw new Error(`${name}() belongs to the agent tools, which this build leaves out. Build it with --debug`);
};

/** The game goes on without an agent. */
export function registerAgent(): void {}

export const MCP_TOOLS: readonly never[] = [];
export const createBranchSession = absent("createBranchSession");
export const defaultDescribe = absent("defaultDescribe");
export const buildToolCallRequest = absent("buildToolCallRequest");
export const buildInitializeRequest = absent("buildInitializeRequest");
export const buildToolsListRequest = absent("buildToolsListRequest");
export const getToolDef = absent("getToolDef");
