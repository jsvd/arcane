/**
 * For the scripts in `tools/` of a project without `@types/node`: whatever comes from Node may be anything. So
 * `arcane check` still finds mistakes in the script itself and in what it does with the game and the engine.
 */
declare module "node:*";
declare var console: any;
declare var crypto: any;
declare var process: any;
declare var Buffer: any;
type Buffer = any;
declare var URL: any;
type URL = any;
declare var WebSocket: any;
declare var performance: any;
declare var TextEncoder: any;
declare var TextDecoder: any;
declare function fetch(...args: any[]): Promise<any>;
declare function setTimeout(...args: any[]): any;
declare function clearTimeout(timer: any): void;
declare function setInterval(...args: any[]): any;
declare function clearInterval(timer: any): void;
declare function structuredClone<T>(value: T): T;
interface ImportMeta { url: string; main: boolean; dirname: string; filename: string; resolve(specifier: string): string }
