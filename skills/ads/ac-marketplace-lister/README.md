# ac-marketplace-lister

Skill que cadastra, edita, renova e remove anúncios no Facebook Marketplace e OLX usando a extensão **Claude in Chrome** (navegador real e logado do usuário). Fluxo: coletar → preencher (sem publicar) e subir fotos → screenshot → confirmação explícita → publicar.

## Requisitos
- Claude in Chrome instalado e conectado; usuário logado no Facebook/OLX nesse Chrome.
- Python 3 com Pillow (só quando as fotos precisam ser divididas/comprimidas).
- Variáveis declaradas em `acs.json` (nome, bairro, cidade e grupos do FB), definidas fora do repo com `acs vars set`.

## Arquivos
- `SKILL.md`: regras fixas do usuário, fluxo, upload de fotos via `file_upload`, Facebook, OLX, renovação automática (7 dias após a publicação).
- `scripts/fb-snippets.js`: trechos JS para colar no `javascript_tool` (descrição, conferência do formulário, leitura da lista, menu, confirmação de publicação).
- `scripts/prepare_photos.py`: agrupa/comprime fotos em lotes ≤3,6 MB para o `file_upload`.

## Avisos
- Formulários mudam sem aviso: localizar por texto/label (`find`/`read_page`), nunca por classe.
- Evite criar muitos anúncios em sequência rápida (o Facebook pode sinalizar automação).
