#!/usr/bin/env node
// ac-linkedin-publisher: transforma artigo do blog em pacote de post para o LinkedIn. Nunca publica.
// Uso: node li.mjs <comando> [--json]   (node li.mjs --help)
// Exit, igual com e sem --json: 0 ok, 1 erro de uso/interno, 2 precisa de revisao, 3 bloqueado.
import { main } from './lib/cli.mjs';

process.exitCode = await main(process.argv.slice(2));
