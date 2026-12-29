---
name: ac-personal-data-remover
description: Audita skills, pastas ou repositórios atrás de dados pessoais e segredos (conteúdo, nomes de arquivo, placeholders, .gitignore, histórico do git) e conduz a correção item a item — variável {{AC_*}} com valor fora do repo, env var + rotação, generalizar, remover ou ignorar. Use antes de commitar ou publicar skills, ao migrar uma skill para o repo ac-skills, ou quando o usuário pedir para auditar, limpar, sanitizar ou tirar dados pessoais.
metadata:
  category: dev
  version: 0.4.0
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/dev/ac-personal-data-remover/`). Nunca edite a cópia instalada no agente: altere no repo, commite e rode `acs update`.

# ac-personal-data-remover

PT-BR, direto. Primeiro **audita**, depois **você (agente) decide** o que fazer com cada achado, aplica, verifica e reaudita até não sobrar FAIL. Dado pessoal que precisa continuar funcionando vira `\{{AC_NOME}}`; o valor fica **fora do repo** (`vars.json` ou ambiente) e o `acs install/update` preenche na cópia instalada.

Script: `scripts/scrub.mjs` (Node ≥ 18, sem dependências; WSL, Windows, Linux, macOS). Rode `node <pasta-desta-skill>/scripts/scrub.mjs <comando> <caminho>`.

## Regras fixas
- **Nunca** imprima, cole no chat, em commit, em log ou em argumento de comando um valor real. O script só mostra versão mascarada (`fu***(len 21)`); faça o mesmo. Não abra `scrub-findings.json` nem `vars.json` para "conferir".
- **Nunca** commite `vars.json`, `scrub-findings.json` ou `backups/` (ficam em `~/.skills-manager/`, permissão 600/700).
- Sempre **dry-run antes** de `--write`. O `--write` faz backup em `~/.skills-manager/backups/<data>/`; apague o backup quando o `verify` passar (ele contém os valores).
- Mostre ao usuário o plano (achado mascarado → decisão) antes de aplicar. Em dúvida se algo é pessoal ou público, **pergunte**.
- Segredo **nunca** vira variável de arquivo: leia de variável de ambiente em runtime e **rotacione** se já foi commitado ou compartilhado.
- Apagar do arquivo **não** apaga do histórico. Valor no histórico: rotacione (se segredo) e reescreva o histórico (`git filter-repo --replace-text` ou BFG) **antes** de tornar o repo público. Reescrever histórico só com o "sim" explícito do usuário.

## 1. Auditar
`scrub.mjs audit <caminho>` (ou `--json` para ler de forma estruturada). Exit 1 se houver FAIL. Checks:

| check | o que olha | status |
|---|---|---|
| `secrets` | tokens GitHub/`sk-`/AWS/Slack, JWT, chave privada, Bearer, `password=`/`DB_PASSWORD=`/`"senha":`, segredo em query string | FAIL |
| `pii` | CPF/CNPJ com dígito verificador válido, e-mail, telefone BR, usuário em caminhos (`C:\Users\…`, `/mnt/c/Users/…`, `/Users/…`), valores já definidos em `vars.json`/ambiente, termos do `--terms` | FAIL |
| `resources` | IDs de Google Docs/Drive e Notion, conta AWS em ARN, hosts internos/ngrok, IPs | WARN |
| `placeholders` | `{{AC_SECRET_*}}` no conteúdo (o `acs` recusa instalar) e variáveis sem valor | FAIL/WARN |
| `files` | `.env`, chaves, credenciais, HAR, cookies, bancos locais; dado pessoal no **nome** do arquivo | FAIL |
| `unscanned` | binários, PDFs, planilhas, imagens, UTF-16/ANSI, > 2 MB | WARN |
| `git-config` | `.gitignore` cobre `.env`/`*.pem`/`*.key`; hook de pre-commit | WARN |
| `history` | o mesmo scan nas linhas adicionadas, nos nomes de arquivo criados/renomeados e nas mensagens de commit de **todo** o histórico (`--all`) do caminho | FAIL |
| `authors` | e-mails de autor/committer que ficariam públicos | WARN |
| `manual` | sempre: revisão de contexto que regex não vê | WARN |

Cada item traz `id`, tipo, variável sugerida, ocorrências, valor mascarado, `arquivo:linha` e a ação sugerida.

Valores claramente fictícios não viram achado: CPF/CNPJ com dígito verificador inválido (ou dígitos todos iguais), e-mail em domínio reservado (`example.com`/`.org`/`.net` e subdomínios, `exemplo.com[.br]`, `.example`, `.test`, `.invalid`, `.localhost`) e telefone cujos 8 últimos dígitos são todos iguais (`90000-0000`). Se um valor real cair nessas regras, defina-o com `set`.

## 2. Completar o que regex não acha (check `manual`)
- **Nomes de empresas, clientes e pessoas:** monte um JSON **fora do repo** (permissão 600) e rode `audit <caminho> --terms <arquivo>` (também vale em `scan`/`verify`). Formatos: `["Nome", ...]`, `{"terms": [...]}` ou `{"doNotName": [{"term": "Nome", "variants": ["Apelido"]}]}` (o mesmo de um `confidentiality.json`). A busca ignora caixa e acento e é por palavra inteira (`_`, hífen, ponto e troca para maiúscula em camelCase contam como fronteira; `nomex` não casa com `nome`); termo composto também é procurado como slug (`nome-composto`, `nome_composto`, `nome.composto`, `nomecomposto`). Pega ids, URLs, e-mails, **nomes de arquivo/pasta** (check `files`) e o **histórico** (conteúdo, nomes de arquivo e mensagens de commit). Variantes contam como um achado só, do termo principal. Nenhum termo é impresso (nem mascarado parcialmente: só `***(len N)`); o script recusa um arquivo de termos dentro do caminho auditado. Apague o arquivo no fim. Termo não vira variável: a decisão normal é generalizar.
- Também procure: nomes de familiares, cidade natal, ids/enums/chaves com o nome real de alguém (`decidedBy: "<nome>"`), placeholder fictício derivado de nome real (domínio que lembra a empresa), teste de regressão que lê dado real e crava valores, texto de PDFs/imagens versionados (extraia o texto com a ferramenta do projeto e varra; regenere o arquivo a partir da fonte já limpa) e nomes de empresas-alvo em fixtures.
Leia os arquivos procurando nomes de pessoas/empresas, endereços, datas de nascimento, IDs de pedido/fila/ticket, URLs com slug pessoal, exemplos copiados de conversas reais, prints. Para cada um que deva continuar funcionando: `node scrub.mjs set AC_NOME` com o valor **pelo stdin** (ex.: `printf '%s' "$VALOR" | node scrub.mjs set AC_NOME`; o valor não vai em argv, mas `$VALOR` precisa ter sido definido sem ficar no histórico: use `read -rs VALOR`. `set` recusa sobrescrever sem `--force`) e rode `audit` de novo: valores definidos passam a ser achados (palavra inteira) em todo lugar.

## 3. Decidir cada achado (matriz de decisão)
| situação | decisão | como |
|---|---|---|
| Dado pessoal que a skill **precisa** em runtime (e-mail, usuário do SO, nome, endereço, ID de planilha própria) | **variável** | `apply --ids <id,...>` (renomeie com `--name id=AC_NOME`) |
| Segredo (token, senha, chave, assinatura de URL) | **env var + rotacionar** | edite para ler `process.env.X` / `$env:X` / `$X`, documente a env exigida, rotacione |
| Dado só ilustrativo (exemplo, fixture, doc) | **generalizar** | troque à mão por `<usuario>`, `fulano@example.com`, `<CPF>`, `<ID_DO_ARQUIVO>`; nome de empresa/pessoa vira nome fictício coerente em todo o repo (ids e nomes de arquivo com `git mv`), rodando os testes depois |
| Arquivo que não deveria estar no repo (`.env`, HAR, cookies, dump, print) | **remover + .gitignore** | apague/mova para fora e adicione ao `.gitignore` |
| Público ou não pessoal (IP de doc, host genérico, ID de exemplo) | **ignorar (falso positivo)** | não selecione o id; registre o motivo no plano |
| Valor no `history` | **reescrever histórico** | rotacione se for segredo; `git filter-repo` só com aprovação |
| `\\\{{AC_X}}` sem valor | definir (`set`) ou, se for documentação, **escapar** com uma `\` antes das chaves (no texto de uma skill, escreva três barras para que a cópia instalada mostre uma) | — |
| Autor com e-mail pessoal | `git config user.email <noreply do provedor>`; reescrever autoria só se o usuário quiser | — |

Variáveis: nome `AC_MAIUSCULAS_COM_UNDERSCORE` (ex.: `AC_FULL_NAME`, `AC_EMAIL`, `AC_OS_USER`, `AC_HOME_ADDRESS`); mesmo valor = mesma variável em todos os arquivos. Valores em `~/.skills-manager/vars.json` (global), `.acs/vars.json` (projeto) ou na variável de ambiente de mesmo nome (precedência: projeto > ambiente > global). Prefixo `AC_SECRET_` é só marcador de segredo pendente: o `acs` recusa instalar.

## 4. Aplicar
1. **Variáveis:** `scrub.mjs apply <caminho> --ids id1,id2` (dry-run: confira as contagens por arquivo), depois o mesmo com `--write`. Grava os valores novos em `vars.json` e remove o arquivo de achados. Outros filtros: `--only email,cpf`, `--skip id`.
2. **O resto:** edição manual conforme a matriz (env, generalizar, remover).
3. **Declarar:** toda variável que virou `\{{AC_X}}` na skill precisa estar em `acs.json` (na raiz da skill): `{"variables": {"AC_X": {"description": "para que serve", "example": "exemplo FALSO"}}, "env": {"NOME_DA_ENV": {"description": "segredo lido em runtime"}}}`. O `example` nunca pode ser um valor real. Sem isso o `acs validate` dá erro ("usada mas não declarada"). Segredos lidos do ambiente vão em `env`.
4. Barra invertida antes de variável (caminho Windows) é dobrada automaticamente; o `acs` lê as barras em pares, então `C:\Users\` + usuário volta igual na instalação. Não "corrija" essa barra extra.

## 5. Verificar e reauditar
- `scrub.mjs verify <caminho>` (exit 1 se sobrou algo; `--extra` inclui recursos) e `scrub.mjs audit <caminho>` até **0 FAIL**; cada WARN restante precisa de decisão explícita.
- No repo ac-skills: `acs validate` (confere `acs.json` x uso), `sh scripts/scan.sh --all` e `acs vars` (lista o que falta definir, sem valores). Para instalar e preencher valores, use a skill `ac-skills-manager`.
- Entregue ao usuário: tabela achado mascarado → decisão, o que ficou como WARN e por quê, e pendências manuais (rotação, histórico, binários).

## Outros comandos
- `scrub.mjs scan <caminho> [--extra] [--terms arquivo]`: só a varredura de conteúdo (grava os achados para o `apply`).
- `scrub.mjs vars`: lista os **nomes** definidos em `vars.json` (nunca os valores).

## Limites
- Regex não entende contexto: o check `manual` e a matriz de decisão são obrigatórios. Sem `--terms`, nome de empresa/pessoa só é achado se já estiver em `vars.json`.
- A varredura lê a árvore de arquivos, não só o que o git versiona: arquivos ignorados (ex.: um `confidentiality.json` local) também aparecem; desconsidere-os ou passe `--exclude`.
- Arquivos não UTF-8 não são lidos nem alterados (evita corromper `.ps1` em ANSI/UTF-16): converta para UTF-8 ou revise à mão.
- O `history` olha só linhas adicionadas no caminho auditado; para repo inteiro audite a raiz e, em caso grave, rode também o gitleaks.
- Não rotaciona segredos nem reescreve histórico: isso é manual e com aprovação.
