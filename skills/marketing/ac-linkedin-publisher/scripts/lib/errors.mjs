export const EXIT = { ok: 0, error: 1, revise: 2, blocked: 3 };

/** Erro esperado, com mensagem para o usuario e exit code proprio. */
export class LiError extends Error {
  constructor(message, code = EXIT.error) {
    super(message);
    this.code = code;
  }
}
export const blocked = (message) => new LiError(message, EXIT.blocked);
