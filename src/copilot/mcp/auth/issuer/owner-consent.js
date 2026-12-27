// @ts-check
import { createConfiguredFsGrant, createConfiguredFsIo } from '#copilot/infra/public/composition/filesystem/configured';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/** @param {string} ticket @param {string} clientFile */
export async function ownerProof(ticket, clientFile) {
    const keyFile = clientFile + '.owner.key';
    if (!/^[a-f0-9-]{36}\.[A-Za-z0-9_-]{43,128}$/u.test(ticket)) throw new Error('Invalid owner ticket');
    const io = createConfiguredFsIo(
        createConfiguredFsGrant({
            id: 'mcp.auth.issuer.owner',
            exactPaths: [keyFile],
            operations: ['read'],
            symlinkPolicy: 'deny',
            durability: ['file-and-directory'],
        }),
    );
    const key = (await io.readTextFresh(keyFile)).content.trim();
    if (!/^[a-f0-9]{64}$/u.test(key)) throw new Error('Invalid owner key');
    return createHmac('sha256', Buffer.from(key, 'hex'))
        .update('aurelin-consent-v1:' + ticket)
        .digest('hex')
        .slice(0, 32);
}

/** @param {string} value */
function escapeHtml(value) {
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

const MAX_PROOF_ATTEMPTS = 3;

/** @param {string} clientFile */
export function createOwnerConsent(clientFile) {
    /** @type {Map<string,{expires:number,params:string,issuer:string,attempts:number}>} */
    const pending = new Map();
    return {
        clear() {
            pending.clear();
        },
        /** @param {import('node:http').ServerResponse} res @param {URLSearchParams} params @param {string} issuer @param {string} scope */
        present(res, params, issuer, scope) {
            const now = Date.now();
            for (const [id, entry] of pending) if (entry.expires <= now) pending.delete(id);
            if (pending.size >= 200) {
                res.writeHead(503, { 'cache-control': 'no-store' });
                res.end();
                return;
            }
            const ticket = randomUUID() + '.' + params.get('code_challenge');
            const saved = new URLSearchParams(params);
            saved.set('scope', scope);
            pending.set(ticket, { attempts: 0, expires: now + 300000, params: saved.toString(), issuer });
            res.writeHead(200, {
                'content-type': 'text/html; charset=utf-8',
                'cache-control': 'no-store',
                // A no-referrer form navigation can send Origin: null. Expose only the origin, never the OAuth query.
                'referrer-policy': 'strict-origin',
                'x-frame-options': 'DENY',
                'content-security-policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
                'x-aurelin-ticket': ticket,
            });
            res.end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>AURELIN · Autorização</title>
 <h1>Autorizar acesso ao AURELIN 4?</h1>
 <p>Prossiga somente se você iniciou esta conexão. Confira o cliente e o destino.</p>
 <dl><dt>Cliente</dt><dd><bdi>${escapeHtml(params.get('client_id') ?? '')}</bdi></dd>
 <dt>Retorno</dt><dd><bdi>${escapeHtml(params.get('redirect_uri') ?? '')}</bdi></dd>
 <dt>Recurso</dt><dd>${escapeHtml(params.get('resource') || issuer)}</dd><dt>Permissões</dt><dd>${escapeHtml(scope)}</dd></dl>
 ${scope.split(' ').includes('repo:admin') ? '<p><strong>Acesso administrativo, inclusive execução de comandos no contêiner.</strong></p>' : ''}
 <p>Na raiz do Dev Container, execute o comando abaixo. Use o resultado somente aqui, em até cinco minutos.</p>
 <pre>node src/copilot/mcp/scripts/approve-owner.js ${escapeHtml(ticket)}</pre>
 <form method="post" action="/oauth/authorize"><input type="hidden" name="ticket" value="${escapeHtml(ticket)}">
 <label>Confirmação local <input type="password" name="proof" autocomplete="off"></label>
 <button name="decision" value="approve">Autorizar</button> <button name="decision" value="deny">Recusar</button></form></html>`);
        },
        /** @param {Record<string,unknown>} body @param {string} issuer */
        async consume(body, issuer) {
            const ticket = String(body['ticket'] ?? '');
            const entry = pending.get(ticket);
            if (!entry || entry.issuer !== issuer || entry.expires <= Date.now()) return { remaining: 0 };
            if (body['decision'] !== 'approve') {
                pending.delete(ticket);
                return { remaining: 0 };
            }
            const proof = typeof body['proof'] === 'string' ? body['proof'].trim() : '';
            let valid = false;
            if (/^[0-9a-f]{32}$/u.test(proof)) {
                const expected = await ownerProof(ticket, clientFile);
                if (pending.get(ticket) !== entry || entry.expires <= Date.now()) return { remaining: 0 };
                valid = timingSafeEqual(Buffer.from(expected), Buffer.from(proof));
            }
            if (!valid && ++entry.attempts < MAX_PROOF_ATTEMPTS)
                return { remaining: MAX_PROOF_ATTEMPTS - entry.attempts };
            pending.delete(ticket);
            return valid ? { params: new URLSearchParams(entry.params), remaining: 0 } : { remaining: 0 };
        },
        /** @param {import('node:http').ServerResponse | import('node:http2').Http2ServerResponse} res @param {string | undefined} accept
         * @param {number} [remaining] */
        presentError(res, accept, remaining = 0) {
            if (!accept || !/text\/html/iu.test(accept) || /application\/json/iu.test(accept)) return false;
            const message =
                remaining > 0
                    ? 'Confirmação incorreta. Volte à página anterior e cole novamente o código. Tentativas restantes: ' +
                      remaining +
                      '.'
                    : 'A autorização foi recusada, expirou ou a origem não pôde ser confirmada. Reinicie a conexão no aplicativo e confira se o navegador envia a origem.';
            res.statusCode = 403;
            for (const [key, value] of Object.entries({
                'content-type': 'text/html; charset=utf-8',
                'cache-control': 'no-store',
                'referrer-policy': 'strict-origin',
                'x-frame-options': 'DENY',
                'content-security-policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
            }))
                res.setHeader(key, value);
            res.end(
                '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>AURELIN · Autorização</title><h1>Acesso não autorizado</h1><p>' +
                    escapeHtml(message) +
                    '</p></html>',
            );
            return true;
        },
    };
}
