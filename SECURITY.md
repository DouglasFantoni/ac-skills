# Política de segurança

## Reportando

Encontrou uma vulnerabilidade, um segredo ou um **dado pessoal exposto** (no código, nas skills ou no histórico)? **Não abra uma issue pública.**

Use o reporte privado do GitHub: aba **Security** do repositório > **Report a vulnerability**
(<https://github.com/DouglasFantoni/ac-skills/security/advisories/new>).

Inclua o arquivo ou commit afetado, o que você viu e, se souber, como reproduzir. Não cole o valor sensível no relato: descreva onde está.

## O que está no escopo

- O instalador `acs` (`cli/`): execução de código, escrita fora dos destinos esperados, vazamento de valores de variáveis.
- Scripts e workflows (`scripts/`, `.github/`).
- As skills em `skills/`, em especial qualquer coisa que possa expor dado pessoal ou agir sem confirmação.
- Segredos ou dados pessoais no repositório ou no histórico.

## Versões suportadas

Só a `main` recebe correções.

## Prevenção

O repositório usa secret scanning com push protection, gitleaks, `scripts/scan.sh` e a skill `ac-personal-data-remover`. Isso reduz o risco, mas não o elimina.
