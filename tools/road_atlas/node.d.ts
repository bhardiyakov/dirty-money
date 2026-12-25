// The few Node functions the command-line tools use (keeps the folder free of dependencies).
declare module 'node:fs' {
	export function readFileSync(path: string, encoding: 'utf8'): string;
	export function writeFileSync(path: string, data: string): void;
	export function mkdirSync(path: string, options: { readonly recursive: boolean }): void;
	export function existsSync(path: string): boolean;
}
declare module 'node:url' { export function fileURLToPath(url: string | URL): string }
declare const process: { readonly argv: readonly string[]; exit(code: number): never };
interface ImportMeta { readonly url: string }
declare class URL { constructor(url: string, base: string); toString(): string }
declare const console: { log(text: string): void; error(text: string): void };
