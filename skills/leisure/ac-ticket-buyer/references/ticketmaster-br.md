# Ticketmaster Brasil (mapeado em 03/12/2026)

## URLs
- Home: `https://www.ticketmaster.com.br`
- Página do artista: `/event/<slug>` com botão "Ir para a compra de ingressos" (`#picker`). Lista as vendas e o status (ex.: "A partir de 03/12 às 10h", "ESGOTADO").
- Venda específica: o slug varia por venda (ex.: `<artista>-<praca>`, `pv-<patrocinador>-<artista>`). Pegue o link na página do artista; não monte a URL.
- `WebFetch` falhou nesse domínio; use o Chrome.

## Fila (Queue-it)
- Redireciona para `ticketmasterbr.queue-it.net`. É outro domínio: o Claude in Chrome pede permissão separada, e um `browser_batch` iniciado em ticketmaster.com.br para no redirect. Autorize o domínio antes da venda, se possível.
- Fila encerrada: caminho `/afterevent.aspx`, texto "Essa fila virtual foi encerrada!".
- Bloco de status com "Ultima atualização HH:MM"; mensagem vista: "Todos os ingressos de todos os setores estão reservados ou em processo de compra."
- A página exibe o ID na fila: não copie nem salve.

## Compra (visto em eventos de estádio e casa de shows)
1. Página da venda: botão **Ver ingressos** em cada data. O texto da página traz preços, taxa, capacidade e limites.
2. **Selecionar setor**: lista à direita + mapa. Setores marcados "Lugar livre" não têm escolha de cadeira.
3. **Selecionar valor**: linhas (Inteira, Desc. 50% Idoso, Meia-Entrada, Meia-Entrada PCD) com `−`/`+`; indisponível em cinza com "ESGOTADO". Há "Limpar seleção" e "Cancelar seleção" no topo.
4. **Continuar** (desabilitado com quantidade zero).

- Setores com preço na página mas ausentes do seletor provavelmente estão esgotados (inferência).
- Use `find` e rótulos visíveis; coordenadas mudam com o tamanho da janela.
5. Tela "Sua seleção": segundo **Continuar** (mesma posição, ~(1453,562) em janela 1568 px).
6. **Termos**: checkbox obrigatório "Aceito as condições do evento e as políticas da bilheteria"; o de marketing é opcional e fica desmarcado. Depois, botão lateral "Aceite as condições para continuar". Exige autorização do usuário.
7. **Endereço de cobrança** (vazio): nome, sobrenome, CEP, estado, cidade, bairro, rua, número, apto. Deve bater com o cartão; pedir ao usuário antes da venda. Botão **Continuar**.
8. Pagamento (parar aqui). A tela diz "ingressos ainda não reservados" até esse ponto.

- Cancelar: "Cancelar seleção" (topo direito) → modal "Cancelar compra" libera tudo.
- Tempo medido: do botão Ver ingressos até Termos, 1 lote de ações (~15 s).

## Regras vistas (confira em cada evento)
- Taxa online de ~20% e limite por CPF (ex.: 6 ingressos, até 2 meias) nos eventos vistos; os limites variam por evento e por data.

## Verificado em 09/12/2026 (teste em um evento de baixa demanda e em uma venda de alta demanda)
**Fila:** sala abre antes da hora ("Horário de início de vendas", contagem, "Atualização HH:MM:SS"). Na hora vira "Você já está na fila" com "Sua senha" e "Horário estimado para entrar no site". A senha não deu prioridade: liberação por sorteio. Mais de uma fila liberou no mesmo horário (~10:20). Ao liberar: "É sua vez!" e redirect para `www.ticketmaster.com.br/event/<slug>` (host muda e o loop injetado morre).

**Layouts da venda:**
- MAPA (uma data): "Ver ingressos" -> `button.sectorOption` -> linhas +/- -> Continuar ×2.
- LISTA (várias datas): `button.pk-fest-head` por data (expande); linhas com `aria-label` "Adicionar um a <Tipo> em <Setor>" / "Remover um de ..." repetidas em TODAS as datas; botão "Comprar agora". Sem mapa nem escolha de assento.
- Setores nas extras: Pista Premium, Pacote Open Bar, Pista, Cadeira Inferior, Cadeira Superior, Upgrade Entrada Antecipada. Tipos: Inteira, Meia-Entrada, Desc. 50% Estatuto Idoso, Acompanhante Meia-Entrada PCD, Meia-Entrada PCD (alguns desabilitados).

**Checkout:** termos `#ck-terms-accept` (obrigatório; ids duplicados ocultos existem: use o visível); `#ck-terms-optin` e `#emailOptin` são marketing, nunca marcar -> (endereço de cobrança só se a conta não tiver salvo; fica salvo após o 1º uso) -> seguro ("Continuar sem seguro"/"Adicionar seguro") -> "Continuar para o pagamento" -> PAGAMENTO com "Reserva 05:00" (Pix ou cartão). A reserva só vale daí. Com endereço salvo: termos→pagamento ~1,4 s; página de venda→pagamento ~4 s. "Detalhes dos participantes" NÃO apareceu para a meia antes do pagamento na venda real.
- Cancelar: "Cancelar seleção" -> "Cancelar compra" libera a reserva.

**Resultado em venda real:** a reserva chegou à tela de pagamento; o pagamento é sempre feito pelo próprio usuário, fora da automação. Assento não aparece; o ingresso vai para o app do provedor. O benefício de meia-entrada não aparece no pedido: levar comprovante.

**Armadilhas:** o filtro do Claude in Chrome bloqueia retorno de URL com query string (não devolver `location.href`); `WebFetch` falha no domínio; `javascript_tool` ~45 s; navegação mata scripts injetados. Em 09/12 o `querySelector` global pegou a data errada (a de outro dia em vez da pretendida) por causa dos rótulos repetidos: sempre escopo por data e conferência pelo resumo.

**Regras por evento (confira em cada um):** Taxa de 20% e até 6 ingressos por CPF (2 meias) nos eventos vistos; limites por data. Vistos em poucos eventos.

**Não verificado:** DOM da fila ativa fora desses eventos; termos de uso quanto a automação (não presuma que é permitida); v4 do script e a extensão em Chrome real; `estado` ser `<select>`.
