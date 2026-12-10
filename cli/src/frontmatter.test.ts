import { describe, expect, it } from 'vitest';
import { parseFrontmatter } from './frontmatter.js';

describe('parseFrontmatter', () => {
  it('lê chaves simples, aspas e metadata aninhado', () => {
    const fm = parseFrontmatter('---\nname: "ac-x"\ndescription: Faz coisas (a, b). Use quando c.\nmetadata:\n  category: dev\n  version: 1.2.3\n---\n\n# x\n');
    expect(fm).toEqual({
      name: 'ac-x',
      description: 'Faz coisas (a, b). Use quando c.',
      metadata: { category: 'dev', version: '1.2.3' },
    });
  });

  it('aceita CRLF e blocos dobrados', () => {
    const fm = parseFrontmatter('---\r\nname: ac-y\r\ndescription: >\r\n  linha um\r\n  linha dois\r\n---\r\n');
    expect(fm?.description).toBe('linha um linha dois');
  });

  it('retorna null sem frontmatter', () => {
    expect(parseFrontmatter('# só markdown')).toBeNull();
  });
});
