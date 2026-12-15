# Modelos e checklist (ac-website-scrapper)

Use estes modelos como ponto de partida. Troque os `<...>` e apague o que não se aplica.

## Como rodar o helper (sequência típica)

```text
1. javascript_tool  text = conteúdo de scripts/capture-helper.js        -> "acs carregado"
2. javascript_tool  text = await __acs.saveWhenReady('01_inicio')       -> {name, bytes, ready}
3. javascript_tool  text = __acs.inventory()                            -> campos, botões, modais
4. javascript_tool  text = await __acs.sweep('radio', {prefix:'02_iniciativa'})
5. javascript_tool  text = __acs.click('Próximo')                       -> avança (recusa "Concluir" etc.)
6. (página nova) injete o helper de novo e repita
```

Select específico: `await __acs.sweep('select', {prefix:'03_motivo', select: document.getElementById('<id>')})`.
Campo com datepicker: `__acs.set(document.getElementById('<id>'), '<valor de teste>')` e aguarde com `await __acs.ready()`.

## Modelo do `INDEX.md`

```markdown
# Mapa do fluxo: <site / fluxo>

Capturado em <data>. Snapshots (outerHTML) na ordem do fluxo. Ponto de parada: <ação final NÃO executada>.
Base de teste: <descrição genérica dos registros usados, sem dados pessoais>.

## Entrada
- 00_<tela> — <o que é>

## Etapa 1 — <nome> (<rota>)
- 01 inicial | 02 variação A | 03 variação B ... (o que mudou em cada uma)

## Etapa N — <nome>
...

## Observações
- Dados pessoais nos HTMLs: sim/não (CPF/CNPJ/e-mail/JWT mascarados por padrão; `raw:true` desliga). Tokens ocultos redigidos: sim/não.
- CSS/JS apontam para caminhos do site: offline abrem sem estilo.
- Não mapeado: <o que ficou de fora e por quê>
```

## Modelo do `REGRAS_E_DESCOBERTAS.md`

```markdown
# Regras e lógica de <site / fluxo>

Mapeado em <data>. Legenda: **[observado]** vi acontecer · **[inferido]** dedução minha · **[a confirmar]** vi o sinal, falta o detalhe.

## 1. Como o fluxo funciona por baixo
(estado na sessão ou no cliente, URLs diretas, carga assíncrona, ids ofuscados, botões por etapa)

## 2. O que condiciona o quê
| Gatilho | Efeito | Marca |
|---|---|---|

## 3. Regras de negócio e cálculos
(fórmulas aparentes, prazos, limites; números de teste rotulados como simulação)

## 4. Validações, avisos e modais
## 5. Rede (rotas e métodos; sem tokens, cookies ou dados pessoais)
## 6. Sessão, perfil e acesso
## 7. Efeitos colaterais do teste e pendências
## 8. O que mapear a seguir
```

## Checklist de descoberta (por tela)
- [ ] Título, passo atual e total de passos; botões de navegação; ação final (não clicar).
- [ ] Campos: obrigatórios, formatos, máscaras, mínimos e máximos, valores padrão, ajuda ao lado.
- [ ] Cada radio, checkbox e opção de select: o que aparece ou some (use `sweep`).
- [ ] Campos que dependem de **data, valor, perfil ou etapa anterior**: varie e compare.
- [ ] Modais e avisos: texto, opções e quando surgem.
- [ ] Números calculados: de onde vêm, o que muda ao variar uma entrada.
- [ ] Mensagens de erro de validação (só dispare se for inofensivo).
- [ ] URL da tela, se aceita acesso direto, e se o estado persiste ao recarregar.
- [ ] Chamadas de rede relevantes (`read_network_requests` com filtro de URL).
- [ ] Tempo de carregamento e se há conteúdo que chega depois (assíncrono).
- [ ] O que sobrou em andamento no site depois do teste.
