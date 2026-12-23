import type { Plugin } from 'vite'
export declare const app: string
export declare function withBrand<T>(config: T): T
export declare function brandPlugin(part: 'main' | 'preload' | 'renderer' | 'test'): Plugin
