---
name: ac-ticket-buyer
description: Acompanha fila virtual (Queue-it, sala de espera) e venda de ingressos e adianta a compra até a tela de PAGAMENTO via Claude in Chrome, com alarme no Windows. Ticketmaster BR mapeado. Use para pré-venda, abertura de venda, fila, novas datas. NÃO paga, não digita cartão/senha/CPF.
metadata:
  category: leisure
  visibility: private
  version: 0.1.1
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/leisure/ac-ticket-buyer/`). Nunca edite a cópia instalada no agente: altere no repo, commite e rode `acs update`.

# ac-ticket-buyer

PT-BR, curto. Em venda ao vivo: aja primeiro, explique depois.

**Aviso de maturidade:** o `scripts/tm-buy.js` v4 e a extensão v2 foram testados só em DOM simulado (jsdom). A v3 (anterior) comprou de verdade. Antes de depender da v4/extensão, teste em evento de baixa demanda e diga ao usuário que ainda não rodou em Chrome real.

## Provedores
| Provedor | Referência |
|---|---|
| Ticketmaster Brasil (Queue-it) | `references/ticketmaster-br.md` (URLs, seletores, layouts, histórico) |

Leia só a referência do provedor da vez. Sem referência: mapeie antes (fim deste arquivo).

## Limites fixos
- Nunca: pagar, confirmar compra, digitar cartão/senha/CPF/documento, resolver CAPTCHA, contornar fila ou antibot.
- Termos: só o checkbox obrigatório, e só com autorização do usuário para a execução atual. Nunca os de marketing.
- Sem seguro; respeitar limite por CPF; uma conta.
- Meia-entrada é declaração de direito do usuário; o script para e ele escolhe/comprova.
- Não salve IDs de fila, tokens ou dados pessoais (endereço só em memória; a extensão apaga após rodar).
- Avise uma vez: automação pode ser detectada e custar posição ou pedido.

## Entrada (pergunte de uma vez só o que faltar)
Evento e URL/slug; datas aceitas (ordem); setores aceitos (ordem); quantidade (padrão 2) e tipo (padrão **inteira**); teto de preço (`maxTotal`); endereço de cobrança para o formulário (só se a conta não tiver salvo); autorização para avançar até antes do pagamento; onde está a fila (Chrome do PC).

## Antes da venda
1. Mapeie o fluxo num evento de baixa demanda do mesmo provedor; pare antes de reservar estoque.
2. Teste o alarme (`scripts/alarm.ps1`, retorna na hora, toca ~12 s em processo separado) e peça confirmação.
3. Checklist: PC sem suspender, volume alto, Não Incomodar off, conta logada, app aberto.
4. A fila deve ser aberta desde o início no Chrome do PC, em aba do grupo do Claude. Posição do celular não passa para o PC. Aba existente: peça para arrastar para o grupo, não abra outra.
5. A entrada na sala não dá posição útil: na hora da venda o sorteio é aleatório. Chegar cedo evita só perder a janela.

## Durante a fila
Somente leitura: não recarregar, navegar, fechar nem duplicar a aba. Alarme + notificação em: mudança de status, ingressos surgindo, redirect, novas datas, erro/CAPTCHA/fila encerrada. Primeira leitura é linha de base; não repita alerta do mesmo estado.

## Detecção da liberação
1. **Extensão** (`extension/`, README com instalação): `queue.js` vê "É sua vez" por MutationObserver; `sale.js` roda a compra ao carregar `/event/<slug>` se armada (slug + validade obrigatórios, claim atômico, uma aba só). Se a extensão está armada, **não chame `__buy`/`__start` manualmente**.
2. **Fallback sem extensão**: `javascript_tool` morre em ~45 s e a página muda de domínio ao liberar. Loop de ≤25 s checando a cada 200 ms que sai no primeiro sinal (texto "É sua vez" OU mudança de host); uma aba por chamada, reabrindo na hora se nada mudou. Ao liberar: alarme + push + script no mesmo turno.
3. Mundos JS: a extensão roda em mundo isolado e o `javascript_tool` no mundo da página; não se enxergam (o DOM é compartilhado). A trava entre ambos é `documentElement.dataset.acBuying`.
4. Registre o tempo real liberação→PAGAMENTO (`ms_since_release` na extensão; `log` e `total_ms` no script).

## Comprar (`scripts/tm-buy.js`)
Guarde o código em `localStorage.tm_code` uma vez; depois `(0,eval)(localStorage.tm_code)` e `window.__start({plan,address,maxTotal})` (retorna na hora). Leia `document.documentElement.dataset.acResult` (JSON) a cada ~3 s até `state:'done'`. Detalhes de `plan` no cabeçalho do script. Plano padrão: inteiras, Superior depois Inferior; meia só se o usuário pedir. Faixa no topo: verde andando, vermelha parada (usuário assume).
- Layouts: MAPA e LISTA detectados; desconhecido para em vermelho. Na LISTA os rótulos repetem em todas as datas, por isso tudo é buscado dentro do container da data.
- O resultado traz `summary` lido **da página**, `verified`, `problems`, `total`. Só reporte ao usuário o que vier de `summary`/`total`; nunca a intenção. Se `ok:false` ou `verified:false`, diga "CONFERIR" e mostre o resumo.
- Duas filas liberadas: compre um par só, deixe a outra aba sem carrinho e avise; dois pares só com pedido explícito e dentro do limite por CPF.

## Depois
Confira "Minhas compras" (data, itens, total). Assento normalmente não aparece; ingresso vai para o app do provedor. Meia: lembre do comprovante na portaria. Atualize a referência com o que mudou.

## Monitoramento recorrente
Tarefa agendada diária, somente leitura (busca web + uma carga da página do evento); notifica só novidade, registra o já avisado, tem data de término.

## Novo provedor
Crie `references/<provedor>.md`: URLs/slug; fila e domínio; mensagens de estado; passos até o pagamento com rótulos exatos; esgotado; limites; o que não foi verificado.
