# AC Ticket Buyer v2 (extensão Chrome MV3)
NÃO testada em Chrome real (só DOM simulado). Nunca paga nem digita cartão.

## Instalar
1. `chrome://extensions` -> Modo desenvolvedor -> Carregar sem compactação -> esta pasta.
2. Clique no ícone: informe o **slug** do evento (depois de `/event/`), validade (min), plano e endereço (JSON) -> ARMAR.
3. Deixe a aba da fila aberta. Ao liberar: bipe + notificação; na página de venda (mesmo slug) a compra roda até o PAGAMENTO, a aba é focada e há notificação com o resumo lido da página.
4. Após rodar (ou ao Desarmar) o endereço é apagado.

## Notas
- Só uma aba reivindica a armada (service worker). Expira no prazo. Evento diferente do slug: ignora.
- `tm-buy.js` aqui é cópia de `../scripts/tm-buy.js`: ao alterar um, copie para o outro.
- Se a extensão está armada, não chame `__buy`/`__start` pelo Claude.
