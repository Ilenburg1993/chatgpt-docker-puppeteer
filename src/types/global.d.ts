/**
 * Global Type Extensions
 *
 * Extensões de tipos nativos do JavaScript/TypeScript. Declarações globais que não pertencem a nenhum módulo
 * específico.
 */

// ============================================================
// Ambient Module Declarations (third-party without @types)
// ============================================================

/** @babel/traverse — sem pacote @types oficial no projeto */
declare module '@babel/traverse' {
    const traverse: (...args: any[]) => any;
    export default traverse;
}

// ============================================================
// Error Extensions
// ============================================================

interface Error {
    /** Detalhes adicionais do erro */
    details?: string | Record<string, unknown> | undefined;

    /** Causa raiz do erro (ES2022+) */
    cause?: Error | unknown;

    /** Histórico de tentativas (recovery systems) */
    history?:
        | Array<{
              attempt?: number;
              error?: unknown;
              errorClass?: string;
              ts?: number;
              timestamp?: number;
              action?: string;
              result?: string;
              [key: string]: unknown;
          }>
        | undefined;

    /** Número de tentativas */
    attempts?: number | undefined;

    /** Operação que causou o erro */
    operation?: string | undefined;

    /** Código de erro (pode ser string, número ou undefined conforme exactOptionalPropertyTypes) */
    code?: string | number | undefined;

    /** Contexto adicional */
    context?: Record<string, unknown> | undefined;

    /** Deprecation warnings */
    originalFunction?: string | undefined;
    replacedBy?: string | undefined;

    /** Status HTTP ou custom */
    status?: number | string | undefined;
    statusCode?: number | string | undefined;
    timeoutMs?: number | undefined;
    lastError?: unknown;
    url?: string | undefined;
    body?: unknown;
    openaiError?: unknown;
    reason_code?: string | undefined;
}

// ============================================================
// Navigator Extensions
// ============================================================

interface Navigator {
    /** User Agent Client Hints API (experimental) */
    userAgentData?: {
        brands: Array<{ brand: string; version: string }>;
        mobile: boolean;
        platform: string;
    };
    keyboard?: {
        getLayoutMap?: () => Promise<Map<string, string>>;
    };
}

// ============================================================
// Puppeteer Types (global para browser context)
// ============================================================

declare class Page {
    evaluate<T>(fn: (...args: unknown[]) => T, ...args: unknown[]): Promise<T>;
    $<T>(selector: string): Promise<T | null>;
    $$<T>(selector: string): Promise<T[]>;
    waitForSelector(selector: string, options?: unknown): Promise<unknown>;
    url(): string;
    close(): Promise<void>;
    on(event: string, listener: (...args: any[]) => void): this;
    once(event: string, listener: (...args: any[]) => void): this;
    removeListener(event: string, listener: (...args: any[]) => void): this;
    click(selector: string, options?: unknown): Promise<void>;
    type(selector: string, text: string, options?: unknown): Promise<void>;
    content(): Promise<string>;
    title(): Promise<string>;
    screenshot(options?: unknown): Promise<Buffer>;
    viewport(): { width: number; height: number } | null;
    browser(): Browser;
    isClosed(): boolean;
    [key: string]: any;
}

declare class Browser {
    close(): Promise<void>;
    pages(): Promise<Page[]>;
    wsEndpoint(): string;
    isConnected(): boolean;
    disconnect(): Promise<void> | void;
    userAgent(): Promise<string>;
    [key: string]: any;
}

declare class BrowserPoolManager {
    constructor(config?: unknown);
    allocate(options?: unknown): Promise<unknown>;
    release(page: unknown): Promise<void>;
    getStats(): unknown;
    initialize?(): Promise<void>;
    removePageFromPool?(taskId: string): void;
    initialized?: boolean;
    shuttingDown?: boolean;
    stats?: Record<string, any>;
    circuitBreaker?: {
        shouldPauseSystem: () => boolean;
        getStatus: () => Record<string, any>;
        registerFailure?: (...args: any[]) => any;
        registerRecovery?: (...args: any[]) => any;
        [key: string]: any;
    } | null;
    [key: string]: any;
}

declare namespace Express {
    interface Application {
        [key: string]: any;
    }
    interface Request {
        /** Request ID adicionado pelo middleware request_id */
        id: string;
        /** Usuário autenticado adicionado pelo middleware de autenticação */
        user?: Record<string, any>;
        /** Token JWT bruto (header Authorization) */
        token?: string;
        [key: string]: any;
    }
    interface Response {
        [key: string]: any;
    }
    interface NextFunction {
        (...args: any[]): any;
    }
}

declare class ToolRegistry {
    [key: string]: any;
}

// ============================================================
// Puppeteer Extra
// ============================================================

declare module 'puppeteer-extra' {
    import type { Browser, ConnectOptions, LaunchOptions } from 'puppeteer';

    export interface PuppeteerExtra {
        use(plugin: unknown): this;
        connect(options?: ConnectOptions & { timeout?: number }): Promise<Browser>;
        launch(options?: LaunchOptions): Promise<Browser>;
    }

    const puppeteer: PuppeteerExtra;
    export default puppeteer;
}

// ============================================================
// Type Helpers Globais
// ============================================================

/**
 * Type helper para objetos dinâmicos com propriedades conhecidas
 */
type DynamicObject<T = unknown> = Record<string, unknown> & T;

/**
 * Type helper para tornar propriedades específicas required
 */
type RequireKeys<T, K extends keyof T> = T & Required<Pick<T, K>>;

/**
 * Type helper para propriedades opcionais
 */
type Optional<T> = T | undefined;

/**
 * Type helper para callbacks
 */
type Callback<T = void> = (error?: Error, result?: T) => void;

/**
 * Type helper para promises que podem retornar void
 */
type MaybePromise<T> = T | Promise<T>;

declare module 'supertest';
