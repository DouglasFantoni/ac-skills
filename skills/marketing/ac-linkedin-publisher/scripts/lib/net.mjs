// Rede: so https, hosts da allowlist (tambem nos redirects), timeout e teto de tamanho.
import { LiError, blocked } from './errors.mjs';

const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

export function assertAllowed(url, allowedHosts) {
  let u;
  try { u = new URL(url); } catch { throw new LiError(`URL inválida: ${url}`); }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) throw blocked(`só https simples é aceito: ${u.origin}`);
  if (!allowedHosts.includes(u.hostname)) throw blocked(`host fora de allowedHosts: ${u.hostname}`);
  return u;
}

/** Devolve {url, contentType, body: Buffer}. `fetchImpl` e injetado nos testes. */
export async function get(url, { allowedHosts, fetchImpl = fetch, maxBytes = 3 * 1024 * 1024 }) {
  let current = assertAllowed(url, allowedHosts);
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetchImpl(current.href, { redirect: 'manual', signal, headers: { 'user-agent': 'ac-linkedin-publisher' } });
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        current = assertAllowed(new URL(location, current).href, allowedHosts);
        continue;
      }
      if (res.status !== 200) throw blocked(`${current.href} respondeu ${res.status} (esperado 200)`);
      return { url: current.href, contentType: res.headers.get('content-type') ?? '', body: await readCapped(res, maxBytes) };
    }
  } catch (e) {
    if (e instanceof LiError) throw e;
    throw new LiError(`falha ao buscar ${current.href}: ${e.cause?.code ?? e.name}`);
  }
  throw blocked(`redirects demais a partir de ${url}`);
}

async function readCapped(res, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.length;
    if (size > maxBytes) throw blocked(`resposta maior que ${maxBytes} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
