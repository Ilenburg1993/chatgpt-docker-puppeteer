// @ts-check
/**
 * tests/unit/copilot/sdk/test_sdk_config_path_f27.spec.js
 *
 * Faixa 27 — Config Path Unification
 *
 * F128: audit de caminhos de config — sdk/ não bypassa @microsoft/copilot-sdk F129: DEFAULT_EXCLUDED_TOOLS acessível via
 * #copilot/sdk barrel F130: initializer.js usa #copilot/sdk (não #copilot/config/session-config) para
 * DEFAULT_EXCLUDED_TOOLS F131: sdk/config.js exporta constantes centrais de config F132: verificar que zero-bypass se
 * mantém após unificação
 *
 * @module tests/unit/copilot/sdk/test_sdk_config_path_f27
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = '/workspaces/chatgpt-docker-puppeteer';
const SRC = join(ROOT, 'src/copilot');
const DEFAULTS_SOURCE = readFileSync(join(SRC, 'config/defaults.js'), 'utf8');

// ─── F132: zero-bypass intacto após mudanças ───────────────────────────────────

describe("F132 — zero-bypass: nenhum arquivo fora de sdk/ importa '@microsoft/copilot-sdk'", () => {
    it('agent/ não importa @microsoft/copilot-sdk diretamente', async () => {
        const { globSync } = await import('glob');
        const files = globSync(`${SRC}/agent/**/*.js`);
        const violations = files.filter((f) => {
            const content = readFileSync(f, 'utf8');
            return (
                content.includes("from '@microsoft/copilot-sdk'") ||
                content.includes('require("@microsoft/copilot-sdk")')
            );
        });
        expect(violations).toHaveLength(0);
    });

    it('api/ não importa @microsoft/copilot-sdk diretamente', async () => {
        const { globSync } = await import('glob');
        const files = globSync(`${SRC}/api/**/*.js`);
        const violations = files.filter((f) => {
            const content = readFileSync(f, 'utf8');
            return (
                content.includes("from '@microsoft/copilot-sdk'") ||
                content.includes('require("@microsoft/copilot-sdk")')
            );
        });
        expect(violations).toHaveLength(0);
    });

    it('observability/ não importa @microsoft/copilot-sdk diretamente', async () => {
        const { globSync } = await import('glob');
        const files = globSync(`${SRC}/observability/**/*.js`);
        const violations = files.filter((f) => {
            const content = readFileSync(f, 'utf8');
            return (
                content.includes("from '@microsoft/copilot-sdk'") ||
                content.includes('require("@microsoft/copilot-sdk")')
            );
        });
        expect(violations).toHaveLength(0);
    });
});

// ─── F129: DEFAULT_EXCLUDED_TOOLS via #copilot/config ──────────

describe('F129 — DEFAULT_EXCLUDED_TOOLS acessível via config barrel', () => {
    it('config barrel exporta DEFAULT_EXCLUDED_TOOLS', async () => {
        const cfg = await import('#copilot/config');
        expect(cfg.DEFAULT_EXCLUDED_TOOLS).toBeDefined();
    });

    it('DEFAULT_EXCLUDED_TOOLS é array frozen', async () => {
        const cfg = await import('#copilot/config');
        const tools = cfg.DEFAULT_EXCLUDED_TOOLS;
        expect(Array.isArray(tools)).toBe(true);
        expect(Object.isFrozen(tools)).toBe(true);
    });

    it('não deve conter exclusões default de tools', () => {
        const match = DEFAULTS_SOURCE.match(/DEFAULT_EXCLUDED_TOOLS\s*=\s*Object\.freeze\((\[[^\]]*\])\)/);
        expect(match).toBeTruthy();
        expect(match?.[1]).toBe('[]');
    });
});

// ─── F130: initializer.js usa #copilot/sdk ────────────────────────────────────

describe('F130 — session-setup.js usa config canônica para DEFAULT_EXCLUDED_TOOLS', () => {
    it('session-setup.js não importa DEFAULT_EXCLUDED_TOOLS de #copilot/config/session-config', () => {
        const content = readFileSync(join(SRC, 'agent/lifecycle/setup/session-setup.js'), 'utf8');
        // Não deve ter o import antigo
        expect(content).not.toContain("import { DEFAULT_EXCLUDED_TOOLS } from '#copilot/config/session-config'");
    });

    it('session-setup.js importa DEFAULT_EXCLUDED_TOOLS do config barrel', () => {
        const content = readFileSync(join(SRC, 'agent/lifecycle/setup/session-setup.js'), 'utf8');
        expect(content).toContain("from '#copilot/config'");
    });

    it('session-setup.js ainda usa DEFAULT_EXCLUDED_TOOLS', () => {
        const content = readFileSync(join(SRC, 'agent/lifecycle/setup/session-setup.js'), 'utf8');
        expect(content).toContain('DEFAULT_EXCLUDED_TOOLS');
    });
});

// ─── F131: DEFAULT_EXCLUDED_TOOLS definido em config/index.js ──────────

describe('F131 — config/index.js exporta DEFAULT_EXCLUDED_TOOLS', () => {
    it('config/index.js tem DEFAULT_EXCLUDED_TOOLS definido localmente', () => {
        const content = readFileSync(join(SRC, 'config/index.js'), 'utf8');
        expect(content).toContain('export const DEFAULT_EXCLUDED_TOOLS');
    });

    it('config barrel exporta DEFAULT_EXCLUDED_TOOLS como array', async () => {
        const config = await import('#copilot/config');
        expect(Array.isArray(config.DEFAULT_EXCLUDED_TOOLS)).toBe(true);
    });

    it('sdk/config.js não existe mais', () => {
        expect(() => readFileSync(join(SRC, 'sdk/config.js'), 'utf8')).toThrow();
    });
});

// ─── F128: audit de zero-bypass completo ──────────────────────────────────────

describe('F128 — audit: nenhum arquivo do projeto importa @microsoft/copilot-sdk diretamente fora de sdk/', () => {
    it('apenas sdk/ importa @microsoft/copilot-sdk', async () => {
        const { globSync } = await import('glob');
        const allFiles = globSync(`${SRC}/**/*.js`);
        const sdkFiles = allFiles.filter((f) => f.includes('/sdk/'));
        const nonSdkFiles = allFiles.filter((f) => !f.includes('/sdk/'));
        expect(sdkFiles.length).toBeGreaterThan(0);

        const violations = nonSdkFiles.filter((f) => {
            const content = readFileSync(f, 'utf8');
            return (
                content.includes("from '@microsoft/copilot-sdk'") ||
                content.includes("require('@microsoft/copilot-sdk')")
            );
        });

        // Se há violações, reportar quais arquivos para facilitar debugging
        const violationPaths = violations.map((f) => f.replace(ROOT + '/', ''));
        expect(violationPaths).toHaveLength(0);
    });
});
