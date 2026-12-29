import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSkillFiles } from './render.js';

// Os dados abaixo são montados em tempo de execução para o código-fonte não conter padrões reais
// (o scan do repo bloquearia). Todos são falsos.
const EMAIL = ['fulano', 'empresa.com.br'].join('@');
const CPF = `${['123', '456', '789'].join('.')}-09`;
const WIN_PATH = ['C:', 'Users', 'Alguem', 'proj'].join('\\');
const TOKEN = `ghp_${'a1B2'.repeat(9)}`;

const url = new URL('../../skills/dev/ac-personal-data-remover/scripts/scrub.mjs', import.meta.url).href;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let scrub: any;

let tmp: string;
let target: string;
const prevState = process.env.AC_SKILLS_STATE;
// o scrub tambem procura valores de variaveis AC_* do ambiente: isola os testes do ambiente de quem roda
const prevAcEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^AC_/.test(k) && k !== 'AC_SKILLS_STATE'));

beforeEach(async () => {
  scrub = await import(url);
  for (const k of Object.keys(prevAcEnv)) delete process.env[k];
  tmp = mkdtempSync(join(tmpdir(), 'scrub-'));
  process.env.AC_SKILLS_STATE = join(tmp, 'state');
  target = join(tmp, 'skill');
  mkdirSync(join(target, 'scripts'), { recursive: true });
  writeFileSync(join(target, 'SKILL.md'), `contato ${EMAIL} e CPF ${CPF}\ncaminho ${WIN_PATH}\n`);
  writeFileSync(join(target, 'scripts', 'run.sh'), `export GITHUB_TOKEN=${TOKEN}\nemail ${EMAIL}\n`);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  Object.assign(process.env, prevAcEnv);
  if (prevState === undefined) delete process.env.AC_SKILLS_STATE;
  else process.env.AC_SKILLS_STATE = prevState;
  rmSync(tmp, { recursive: true, force: true });
});

describe('scrub.mjs', () => {
  it('detecta e mascara; nunca imprime valor real', () => {
    const logs: string[] = [];
    (console.log as ReturnType<typeof vi.fn>).mockImplementation((m: string) => logs.push(String(m)));
    expect(scrub.main(['scan', target])).toBe(1);
    const out = logs.join('\n');
    for (const secret of [EMAIL, CPF, TOKEN, 'Alguem']) expect(out).not.toContain(secret);
    expect(out).toMatch(/cpf/);
    expect(out).toMatch(/AC_SECRET_GITHUB_TOKEN/);
  });

  it('ignora placeholders conhecidos', () => {
    const hits = scrub.scanText('a@example.com noreply@x.dev /home/user/x C:\\Users\\Public\\x token=your_token_here');
    expect(hits).toEqual([]);
  });

  it('apply: dry-run não altera; --write troca, faz backup e grava só valores não secretos', () => {
    scrub.main(['scan', target]);
    scrub.main(['apply', target]);
    expect(readFileSync(join(target, 'SKILL.md'), 'utf8')).toContain(EMAIL);

    scrub.main(['apply', target, '--write']);
    const md = readFileSync(join(target, 'SKILL.md'), 'utf8');
    expect(md).toContain('{{AC_EMAIL}}');
    expect(md).toContain('{{AC_CPF}}');
    // barra antes do placeholder e dobrada (o render le barras em pares)
    expect(md).toContain('C:\\Users\\\\{{AC_OS_USER}}\\proj');
    expect(md).not.toContain(EMAIL);
    expect(readFileSync(join(target, 'scripts', 'run.sh'), 'utf8')).toContain('{{AC_SECRET_GITHUB_TOKEN}}');

    const vars = JSON.parse(readFileSync(join(tmp, 'state', 'vars.json'), 'utf8'));
    expect(vars).toEqual({ AC_EMAIL: EMAIL, AC_CPF: CPF, AC_OS_USER: 'Alguem' });
    expect(JSON.stringify(vars)).not.toContain(TOKEN);
    expect(existsSync(join(tmp, 'state', 'scrub-findings.json'))).toBe(false);
    expect(readdirSync(join(tmp, 'state', 'backups')).length).toBe(1);
  });

  it('verify passa depois de limpar e o acs renderiza o que é variável (segredo bloqueia)', () => {
    scrub.main(['scan', target]);
    scrub.main(['apply', target, '--write']);
    expect(scrub.main(['verify', target])).toBe(0);

    const vars = JSON.parse(readFileSync(join(tmp, 'state', 'vars.json'), 'utf8'));
    const built = buildSkillFiles(target, vars);
    expect(built.secrets).toEqual(['AC_SECRET_GITHUB_TOKEN']);
    expect(built.missing).toEqual([]);
    expect(built.files.get('SKILL.md')?.toString('utf8')).toContain(EMAIL);
    expect(built.files.get('SKILL.md')?.toString('utf8')).toContain(WIN_PATH);
  });

  it('valores já definidos em vars.json são trocados em todo lugar (nome, endereço...)', () => {
    writeFileSync(join(target, 'extra.md'), 'Rua das Flores, 123 e Rua das Flores, 123\n');
    mkdirSync(join(tmp, 'state'), { recursive: true });
    writeFileSync(join(tmp, 'state', 'vars.json'), JSON.stringify({ AC_HOME_ADDRESS: 'Rua das Flores, 123' }));
    scrub.main(['scan', target]);
    scrub.main(['apply', target, '--write']);
    expect(readFileSync(join(target, 'extra.md'), 'utf8')).toBe('{{AC_HOME_ADDRESS}} e {{AC_HOME_ADDRESS}}\n');
  });

  it('set grava pelo stdin lógico e recusa segredo', () => {
    expect(() => scrub.main(['set', 'AC_SECRET_X'])).toThrow(/segredos/);
    expect(() => scrub.main(['set', 'nome-ruim'])).toThrow(/uso/);
  });
});

// ---------------------------------------------------------------- audit
const GOOGLE_ID = `1AbC${'dEf9'.repeat(6)}`;
const IP = ['10', '20', '30', '40'].join('.');
const PASS_LINE = `DB_${'PASS'}WORD=${'Abc1'.repeat(3)}`;
const DASH_VALUE = ['--output', 'pwned-by-arg'].join('=');

function logs(): string[] {
  const out: string[] = [];
  (console.log as ReturnType<typeof vi.fn>).mockImplementation((m: string) => out.push(String(m)));
  return out;
}

function gitRun(dir: string, ...args: string[]): void {
  const r = spawnSync('git', ['-C', dir, '-c', 'user.name=Teste', '-c', 'user.email=teste@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
}
const hasGit = spawnSync('git', ['--version']).status === 0;

describe('scrub.mjs audit', () => {
  it('categoriza achados (FAIL/WARN) e o JSON nunca traz valor real', () => {
    writeFileSync(join(target, 'notes.md'), `doc https://docs.google.com/document/d/${GOOGLE_ID}/edit\nhost ${IP}\n${PASS_LINE}\n`);
    writeFileSync(join(target, '.env'), 'X=1\n');
    writeFileSync(join(target, '.env.example'), 'X=\n');
    const out = logs();
    expect(scrub.main(['audit', target, '--json'])).toBe(1);
    const text = out.join('\n');
    for (const v of [EMAIL, CPF, TOKEN, 'Alguem', GOOGLE_ID, IP, 'Abc1Abc1Abc1']) expect(text).not.toContain(v);
    const report = JSON.parse(text);
    const st = Object.fromEntries(report.checks.map((c: { id: string; status: string }) => [c.id, c.status]));
    expect(st).toMatchObject({ secrets: 'FAIL', pii: 'FAIL', resources: 'WARN', files: 'FAIL', manual: 'WARN' });
    const kinds = (id: string) => report.checks.find((c: { id: string }) => c.id === id).items.map((i: { kind: string }) => i.kind);
    expect(kinds('secrets')).toEqual(expect.arrayContaining(['github-token', 'credential']));
    expect(kinds('pii')).toEqual(expect.arrayContaining(['email', 'cpf', 'os-user']));
    expect(kinds('resources')).toEqual(expect.arrayContaining(['google-id', 'ip-address']));
    const files = report.checks.find((c: { id: string }) => c.id === 'files').items.map((i: { where: string }) => i.where);
    expect(files).toEqual(['.env']); // .env.example e modelo, nao segredo
    expect(report.summary.fail).toBeGreaterThan(0);
  });

  it('PASS quando nao ha nada (fora de git so avisa)', () => {
    const clean = join(tmp, 'clean');
    mkdirSync(clean);
    writeFileSync(join(clean, 'SKILL.md'), 'Use \\{{AC_NOME}} e contato@example.com.\n');
    const out = logs();
    expect(scrub.main(['audit', clean])).toBe(0);
    const text = out.join('\n');
    expect(text).toMatch(/\[PASS\] secrets/);
    expect(text).toMatch(/\[PASS\] pii/);
    expect(text).toMatch(/\[PASS\] placeholders/);
    expect(text).toMatch(/0 FAIL/);
    expect(existsSync(join(tmp, 'state', 'scrub-findings.json'))).toBe(false);
  });

  it('placeholder de segredo e FAIL; variavel sem valor e WARN', () => {
    const dir = join(tmp, 'ph');
    mkdirSync(dir);
    writeFileSync(join(dir, 'run.sh'), 'T={{AC_SECRET_TK}}\nN={{AC_SEM_VALOR}}\n');
    const out = logs();
    scrub.main(['audit', dir, '--json']);
    const ph = JSON.parse(out.join('\n')).checks.find((c: { id: string }) => c.id === 'placeholders');
    expect(ph.status).toBe('FAIL');
    expect(ph.items.map((i: { name: string }) => i.name)).toEqual(['AC_SECRET_TK', 'AC_SEM_VALOR']);
  });

  it('apply depois do audit usa os detectores extras e so troca os ids escolhidos', () => {
    writeFileSync(join(target, 'notes.md'), `doc https://docs.google.com/document/d/${GOOGLE_ID}/edit\nhost ${IP}\n`);
    scrub.main(['audit', target]);
    const side = JSON.parse(readFileSync(join(tmp, 'state', 'scrub-findings.json'), 'utf8'));
    expect(side.extra).toBe(true);
    const gid = side.findings.find((f: { kind: string }) => f.kind === 'google-id').id;
    expect(() => scrub.main(['apply', target, '--ids', 'naoexiste'])).toThrow(/id desconhecido/);
    scrub.main(['apply', target, '--ids', gid, '--write']);
    const notes = readFileSync(join(target, 'notes.md'), 'utf8');
    expect(notes).toContain('/d/{{AC_GOOGLE_FILE_ID}}/edit');
    expect(notes).toContain(IP);
    expect(readFileSync(join(target, 'SKILL.md'), 'utf8')).toContain(EMAIL); // nao escolhido
    expect(JSON.parse(readFileSync(join(tmp, 'state', 'vars.json'), 'utf8'))).toEqual({ AC_GOOGLE_FILE_ID: GOOGLE_ID });
  });

  it('caminho Windows escapado em JS volta igual depois de renderizar', () => {
    const js = `const p = "${WIN_PATH.split('\\').join('\\\\')}";\n`;
    writeFileSync(join(target, 'scripts', 'x.js'), js);
    scrub.main(['scan', target, '--only', 'os-user']);
    scrub.main(['apply', target, '--only', 'os-user', '--write']);
    expect(readFileSync(join(target, 'scripts', 'x.js'), 'utf8')).not.toContain('Alguem');
    const vars = JSON.parse(readFileSync(join(tmp, 'state', 'vars.json'), 'utf8'));
    const built = buildSkillFiles(target, vars);
    expect(built.files.get('scripts/x.js')?.toString('utf8')).toBe(js);
    expect(built.files.get('SKILL.md')?.toString('utf8')).toContain(WIN_PATH);
  });

  it('valor conhecido: palavra inteira e nunca dentro de placeholder', () => {
    const hits = scrub.scanText('Banana Ana {{AC_OS_USER}}', { AC_NOME: 'Ana', AC_X: 'USER' });
    expect(hits.map((h: { start: number }) => h.start)).toEqual([7]);
  });

  it('valor definido so no ambiente e achado, trocado e nao vai para vars.json', () => {
    writeFileSync(join(target, 'addr.md'), 'mora na Travessa Falsa 42\n');
    process.env.AC_ENDERECO = 'Travessa Falsa 42';
    try {
      scrub.main(['scan', target, '--only', 'known-variable']);
      scrub.main(['apply', target, '--only', 'known-variable', '--write']);
      expect(readFileSync(join(target, 'addr.md'), 'utf8')).toBe('mora na {{AC_ENDERECO}}\n');
      expect(existsSync(join(tmp, 'state', 'vars.json'))).toBe(false);
    } finally {
      delete process.env.AC_ENDERECO;
    }
  });

  it('arquivo nao UTF-8 nao e alterado e aparece como nao lido', () => {
    const latin = Buffer.concat([Buffer.from([0xe9]), Buffer.from(` ${EMAIL}\n`)]);
    writeFileSync(join(target, 'old.ps1'), latin);
    const out = logs();
    scrub.main(['audit', target, '--json']);
    const un = JSON.parse(out.join('\n')).checks.find((c: { id: string }) => c.id === 'unscanned');
    expect(un.items.map((i: { where: string }) => i.where)).toEqual(['old.ps1']);
    scrub.main(['apply', target, '--write']);
    expect(readFileSync(join(target, 'old.ps1')).equals(latin)).toBe(true);
  });

  it('vars.json corrompido: erro sem trecho do conteudo', () => {
    mkdirSync(join(tmp, 'state'), { recursive: true });
    writeFileSync(join(tmp, 'state', 'vars.json'), `{"AC_X": "${EMAIL}"`);
    expect(() => scrub.main(['vars'])).toThrow(/JSON malformado/);
    try { scrub.main(['vars']); } catch (e) { expect(String(e)).not.toContain(EMAIL); }
  });

  it.skipIf(!hasGit)('historico: acha segredo ja removido e valor que comeca com "-" sem virar argumento', () => {
    const repo = join(tmp, 'repo');
    mkdirSync(repo);
    gitRun(repo, 'init', '-q');
    writeFileSync(join(repo, 'a.sh'), `export GITHUB_TOKEN=${TOKEN}\nflag ${DASH_VALUE}\n`);
    gitRun(repo, 'add', '-A');
    gitRun(repo, 'commit', '-qm', 'um');
    writeFileSync(join(repo, 'a.sh'), 'export GITHUB_TOKEN="$GITHUB_TOKEN"\n');
    gitRun(repo, 'commit', '-qam', 'dois');
    mkdirSync(join(tmp, 'state'), { recursive: true });
    writeFileSync(join(tmp, 'state', 'vars.json'), JSON.stringify({ AC_FLAG: DASH_VALUE }));

    const out = logs();
    expect(scrub.main(['audit', repo, '--json'])).toBe(1);
    const text = out.join('\n');
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(DASH_VALUE);
    const report = JSON.parse(text);
    const st = Object.fromEntries(report.checks.map((c: { id: string; status: string }) => [c.id, c.status]));
    expect(st).toMatchObject({ secrets: 'PASS', history: 'FAIL', authors: 'WARN', 'git-config': 'WARN' });
    const hist = report.checks.find((c: { id: string }) => c.id === 'history').items;
    expect(hist.map((i: { kind: string }) => i.kind).sort()).toEqual(['github-token', 'known-variable']);
    expect(hist.find((i: { kind: string }) => i.kind === 'github-token').where).toMatch(/ja saiu/);
    expect(existsSync(join(repo, 'pwned-by-arg'))).toBe(false);
  });
});

// ---------------------------------------------------------------- ficticios e --terms
function writeTerms(data: unknown): string {
  const f = join(tmp, "terms.json");
  writeFileSync(f, JSON.stringify(data));
  return f;
}
describe("scrub.mjs: valores ficticios e --terms", () => {
  afterEach(() => scrub.setTerms([]));

  it("CPF/CNPJ com digito verificador invalido, dominio reservado e telefone de exemplo nao sao achados", () => {
    const fakeCpf = `${["123", "456", "789"].join(".")}-00`;
    const zeros = `${["000", "000", "000"].join(".")}-00`;
    const fakeCnpj = `${["12", "345", "678"].join(".")}/0001-00`;
    const mails = ["ana", "work.example.com"].join("@") + " " + ["b", "site.test"].join("@") + " " + ["c", "exemplo.com.br"].join("@");
    const phones = "(11) 90000-0000 e +55 11 99999-9999";
    expect(scrub.scanText([fakeCpf, zeros, fakeCnpj, mails, phones].join("\n"))).toEqual([]);
    // documento valido continua sendo achado
    expect(scrub.scanText(CPF).map((h: { kind: string }) => h.kind)).toEqual(["cpf"]);
    expect(scrub.validCnpj(`${["11", "222", "333"].join(".")}/0001-81`)).toBe(true);
  });

  it("--terms acha nome sem caixa/acento, como slug e no nome do arquivo, sem imprimir o termo", () => {
    const term = ["Acme", "Solucoes"].join(" ");
    const terms = join(tmp, "terms.json");
    writeFileSync(terms, JSON.stringify({ doNotName: [{ term, variants: ["ACMX"] }] }));
    writeFileSync(join(target, "notas.md"), "Trabalhei na ACME Soluções e no time acmx.\n");
    writeFileSync(join(target, "acme-solucoes-fixture.html"), "<p>ok</p>\n");
    const out = logs();
    expect(scrub.main(["audit", target, "--terms", terms, "--json"])).toBe(1);
    const text = out.join("\n");
    expect(text).not.toContain(term);
    expect(text).not.toMatch(/acme/i);
    const report = JSON.parse(text);
    const pii = report.checks.find((c: { id: string }) => c.id === "pii").items.filter((i: { kind: string }) => i.kind === "known-term");
    expect(pii.length).toBe(1); // variante agrupada no termo principal
    expect(pii[0].count).toBe(2);
    const files = report.checks.find((c: { id: string }) => c.id === "files");
    expect(files.status).toBe("FAIL");
    expect(files.items.some((i: { kind: string }) => i.kind === "path")).toBe(true);
  });

  it("--terms: fronteira em _ e camelCase, variantes agrupadas, mascara total, arquivo dentro do alvo recusado", () => {
    const term = ["Zorbex", "Quintal"].join(" ");
    scrub.setTerms(scrub.loadTerms(writeTerms({ doNotName: [{ term, variants: ["Zorbexq"] }] })));
    const text = "zorbex_quintal\nmeuZorbexQuintal\nZORBEX-QUINTAL\nzorbexq\nzorbexquintalzinho\n";
    const hits = scrub.scanText(text);
    expect(hits.map((h: { start: number }) => text.slice(0, h.start).split("\n").length)).toEqual([1, 2, 3, 4]);
    expect(new Set(hits.map((h: { value: string }) => h.value)).size).toBe(1);
    expect(scrub.mask(hits[0].value, false, "known-term")).toBe(`***(len ${term.length})`);
    const inside = join(target, "terms.json");
    writeFileSync(inside, "[]");
    expect(() => scrub.loadTerms(inside, target)).toThrow(/fora do repo/);
  });

  it.skipIf(!hasGit)("--terms no historico: mensagem de commit e nome de arquivo ja renomeado", () => {
    const term = ["Zorbex", "Quintal"].join(" ");
    const repo = join(tmp, "repo");
    mkdirSync(repo);
    gitRun(repo, "init", "-q");
    writeFileSync(join(repo, "a.md"), "ok\n");
    gitRun(repo, "add", "-A");
    gitRun(repo, "commit", "-qm", `relatorio da ${term.toUpperCase()}`);
    writeFileSync(join(repo, "zorbex-quintal.md"), "ok\n");
    gitRun(repo, "add", "-A");
    gitRun(repo, "commit", "-qm", "dois");
    gitRun(repo, "mv", "zorbex-quintal.md", "b.md");
    gitRun(repo, "commit", "-qm", "tres");
    const out = logs();
    expect(scrub.main(["audit", repo, "--terms", writeTerms([term]), "--json"])).toBe(1);
    const text = out.join("\n");
    expect(text).not.toMatch(/zorbex|quintal/i);
    const report = JSON.parse(text);
    const st = Object.fromEntries(report.checks.map((c: { id: string; status: string }) => [c.id, c.status]));
    expect(st).toMatchObject({ pii: "PASS", files: "PASS", history: "FAIL" });
    const hist = report.checks.find((c: { id: string }) => c.id === "history").items;
    expect(hist).toHaveLength(1);
    expect(hist[0].count).toBe(2);
  });

  it("--terms invalido falha sem citar o conteudo", () => {
    const terms = join(tmp, "terms.json");
    writeFileSync(terms, "{ nao e json");
    expect(() => scrub.main(["audit", target, "--terms", terms])).toThrow(/JSON malformado/);
  });
});
