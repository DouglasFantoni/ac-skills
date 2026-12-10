import { readFileSync } from 'node:fs';

/** Lê um JSON tolerando BOM UTF-8 (Bloco de Notas, Set-Content do PowerShell 5.1). Lança SyntaxError sem expor conteúdo. */
export function readJsonFile(file: string): unknown {
  const text = readFileSync(file, 'utf8').replace(/^﻿/, '');
  try {
    return JSON.parse(text);
  } catch {
    // o Node cita trechos do JSON na mensagem (podem ser valores): descarta
    throw new SyntaxError('JSON malformado');
  }
}
