#!/usr/bin/env python3
"""Escolhe o melhor candidato para um item da lista de compras.

Uso:  python escolher.py entrada.json            (ou JSON via stdin)
Saída: JSON em stdout com escolhido, alternativas que valem a pena e descartados.

Entrada:
{
  "produto": {                       # entrada do produtos.yaml (já convertida para JSON)
    "id": "arroz", "regra": "custo_beneficio",   # marca_fixa | menor_preco | custo_beneficio
    "marcas_preferidas": ["Marca A"], "marcas_bloqueadas": ["X"], "marcas_evitar": ["Y"],
    "tamanho": "5kg",                # opcional: tamanho alvo do pacote
    "tolerancia_tamanho": 0.2,       # opcional (fração). default 0.2
    "margem_marca": 0.15,            # opcional: quanto a mais aceita pagar pela marca preferida
    "substituir": true               # opcional: false = sem marca preferida elegível, não escolhe outra
  },
  "candidatos": [{"sku": "1", "nome": "Arroz Marca A Tipo 1 5kg", "marca": "Marca A",
                   "preco": 27.9, "preco_de": 31.9, "disponivel": true,
                   "promo": "Leve 3 pague 2", "url": "..."}],
  "historico": [{"data": "2026-10-01", "preco_unit": 5.2}],   # opcional, mesmo produto
  "quantidade": 2,                   # da lista, em pacotes do tamanho alvo -> devolve quantidade_carrinho
  "limiar_alternativa": 0.10,        # opcional: alternativa precisa ser X% mais barata/unidade
  "limiar_promo_historico": 0.10     # opcional
}
Só stdlib.
"""
import json
import math
import re
import statistics
import sys
import unicodedata

UNIDADES = {
    "kg": ("kg", 1.0), "g": ("kg", 0.001), "gr": ("kg", 0.001), "mg": ("kg", 1e-6),
    "l": ("l", 1.0), "lt": ("l", 1.0), "lts": ("l", 1.0), "litro": ("l", 1.0), "litros": ("l", 1.0),
    "ml": ("l", 0.001),
    "un": ("un", 1.0), "und": ("un", 1.0), "unid": ("un", 1.0), "unidade": ("un", 1.0),
    "unidades": ("un", 1.0), "rolo": ("un", 1.0), "rolos": ("un", 1.0),
    "sache": ("un", 1.0), "saches": ("un", 1.0), "capsula": ("un", 1.0), "capsulas": ("un", 1.0),
    "m": ("m", 1.0), "mt": ("m", 1.0), "metros": ("m", 1.0),
    "fl": ("fl", 1.0), "fls": ("fl", 1.0), "folhas": ("fl", 1.0),
}
NUM = r"(\d+(?:[.,]\d+)?)"
UN = r"(kg|gr|g|mg|litros|litro|lts|lt|l|ml|unidades|unidade|unid|und|un|rolos|rolo|saches|sache|capsulas|capsula|metros|mt|m|folhas|fls|fl)\b"


def _norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return s


def _num(s):
    return float(s.replace(",", "."))


def parse_tamanho(texto):
    """Retorna (quantidade_total, unidade_base) ou None. Entende '6x200ml', '2 un de 1kg', 'c/12'."""
    t = _norm(texto)
    m = re.search(r"(\d+)\s*(?:x|un\.? de|unidades de)\s*" + NUM + r"\s*" + UN, t)
    if m:
        base, f = UNIDADES[m.group(3)]
        return int(m.group(1)) * _num(m.group(2)) * f, base
    mult = 1
    m = re.match(r"\s*(\d+)\s*unidades de\b", t) or re.search(r"\b(\d+)\s*(?:unidades|unid|un)\s*$", t)
    if m and re.search(NUM + r"\s*(kg|gr|g|mg|litros|litro|lts|lt|l|ml)\b", t):
        mult = int(m.group(1))
    m = re.search(r"\b(\d+)\s*(?:unidades|un)\b.*\bcada\b", t)
    if m:
        mult = int(m.group(1))
    if mult > 1:
        r = parse_tamanho(re.sub(r"\b\d+\s*(?:unidades|unid|un)\b|\bcada\b", " ", t))
        if r and r[1] in ("kg", "l", "fl"):
            return r[0] * mult, r[1]
    achados = [(_num(n), u) for n, u in re.findall(NUM + r"\s*" + UN, t)]
    bases = {UNIDADES[u][0]: n * UNIDADES[u][1] for n, u in reversed(achados)}
    # papel higiênico: '24 rolos 30m' -> 720 m (compara por metro, não por rolo)
    rolos = [n for n, u in achados if UNIDADES[u][0] == "un"]
    if rolos and "m" in bases:
        return rolos[0] * bases["m"], "m"
    # papel toalha: compara por folha ('600 folhas 3 rolos' -> 600 fl, total)
    if "fl" in bases:
        return bases["fl"], "fl"
    for pref in ("kg", "l", "un", "m"):
        for n, u in achados:
            base, f = UNIDADES[u]
            if base == pref:
                return n * f, base
    m = re.search(r"(?:c/|com|pack|kit)\s*(\d+)", t)
    if m:
        return float(m.group(1)), "un"
    return None


def preco_efetivo(c):
    """Aplica 'leve N pague M' ao preço unitário do pacote (supõe que vale comprar N)."""
    promo = _norm(c.get("promo", ""))
    m = re.search(r"leve\s*(\d+)\s*pague\s*(\d+)", promo)
    if m:
        n, p = int(m.group(1)), int(m.group(2))
        return c["preco"] * p / n, n
    return c["preco"], 1


def main():
    # UTF-8 explícito: no Windows o padrão é cp1252 e corrompe acentos dos nomes
    if len(sys.argv) > 1:
        with open(sys.argv[1], encoding="utf-8-sig") as f:
            raw = f.read()
    else:
        raw = sys.stdin.buffer.read().decode("utf-8-sig")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    e = json.loads(raw)
    prod = e["produto"]
    regra = prod.get("regra", "custo_beneficio")
    pref = [_norm(b) for b in prod.get("marcas_preferidas", [])]
    bloq = [_norm(b) for b in prod.get("marcas_bloqueadas", [])]
    evitar = [_norm(b) for b in prod.get("marcas_evitar", [])]
    tol = prod.get("tolerancia_tamanho", 0.2)
    margem = prod.get("margem_marca", 0.15)
    lim_alt = e.get("limiar_alternativa", 0.10)
    alvo = parse_tamanho(prod["tamanho"]) if prod.get("tamanho") else None

    validos, descartados = [], []
    for c in e.get("candidatos", []):
        marca = _norm(c.get("marca") or "")
        nome = _norm(c.get("nome"))
        motivo = None
        if c.get("disponivel") is False:
            motivo = "indisponível"
        elif any(b and (b in marca or b in nome) for b in bloq):
            motivo = "marca bloqueada"
        # hortifruti/padaria vendidos por "unidade aprox." comparam por unidade, não por kg
        tam = (1.0, "un") if "aprox" in nome else parse_tamanho(c.get("tamanho") or c.get("nome", ""))
        if motivo:
            descartados.append({"sku": c.get("sku"), "nome": c.get("nome"), "motivo": motivo})
            continue
        pe, leve = preco_efetivo(c)
        item = dict(c)
        item["eh_preferida"] = any(p and (p in marca or p in nome) for p in pref)
        item["eh_evitar"] = any(b and (b in marca or b in nome) for b in evitar)
        item["preco_efetivo_pacote"] = round(pe, 2)
        item["leve_n"] = leve
        if tam and tam[0] > 0:
            item["tamanho_total"], item["unidade_base"] = tam
            item["preco_unit"] = round(pe / tam[0], 4)
        else:
            item["preco_unit"] = None
        item["no_tamanho"] = True
        if alvo and tam:
            item["no_tamanho"] = tam[1] == alvo[1] and abs(tam[0] - alvo[0]) <= alvo[0] * tol
        elif alvo and not tam:
            item["no_tamanho"] = False
        item["em_promo"] = bool(c.get("promo")) or (c.get("preco_de") or 0) > c["preco"]
        validos.append(item)

    # só compara preço/unidade dentro da mesma unidade-base (kg, l, un, m, fl)
    from collections import Counter
    base_ref = alvo[1] if alvo else (Counter(i.get("unidade_base") for i in validos if i.get("unidade_base")).most_common(1) or [(None,)])[0][0]
    if base_ref:
        for i in validos:
            if i.get("unidade_base") != base_ref:
                i["no_tamanho"] = False

    def chave(i):  # preço unitário quando houver, senão preço do pacote
        return i["preco_unit"] if i["preco_unit"] is not None else i["preco_efetivo_pacote"]

    elegiveis = [i for i in validos if i["no_tamanho"]]
    if regra == "marca_fixa":
        elegiveis = [i for i in elegiveis if i["eh_preferida"]]
    # marcas a evitar só entram se não houver nenhuma outra opção elegível
    usou_evitar = bool(elegiveis) and all(i["eh_evitar"] for i in elegiveis)
    if not usou_evitar:
        elegiveis = [i for i in elegiveis if not i["eh_evitar"]]

    escolhido, justificativa = None, ""
    if elegiveis:
        mais_barato = min(elegiveis, key=chave)
        if regra == "custo_beneficio":
            prefs = [i for i in elegiveis if i["eh_preferida"]]
            melhor_pref = min(prefs, key=chave) if prefs else None
            if melhor_pref and chave(melhor_pref) <= chave(mais_barato) * (1 + margem):
                escolhido = melhor_pref
                justificativa = f"marca preferida dentro da margem de {int(margem*100)}% do mais barato"
            else:
                escolhido = mais_barato
                justificativa = ("menor preço/unidade; preferida ficou "
                                 f"{round((chave(melhor_pref)/chave(mais_barato)-1)*100)}% mais cara"
                                 if melhor_pref else "menor preço/unidade (nenhuma marca preferida disponível)")
        else:
            escolhido = mais_barato
            justificativa = "marca fixa, melhor preço/unidade" if regra == "marca_fixa" else "menor preço/unidade"
    # substituir: false -> não troca a marca preferida por outra; só reporta
    if escolhido and pref and prod.get("substituir") is False and not escolhido["eh_preferida"]:
        escolhido, justificativa = None, "nenhuma marca preferida elegível e substituir: false"

    # alternativas que valem a pena (qualquer tamanho, mesma unidade base)
    alternativas = []
    if escolhido:
        for i in validos:
            if i is escolhido or i["eh_evitar"] or regra == "marca_fixa" and not i["eh_preferida"]:
                continue
            motivos = []
            if (i["preco_unit"] and escolhido["preco_unit"]
                    and i.get("unidade_base") == escolhido.get("unidade_base")
                    and i["preco_unit"] <= escolhido["preco_unit"] * (1 - lim_alt)):
                eco = round((1 - i["preco_unit"] / escolhido["preco_unit"]) * 100)
                motivos.append(f"{eco}% mais barato por {i['unidade_base']}"
                               + ("" if i["no_tamanho"] else " (outro tamanho de pacote)"))
            desc = 1 - i["preco"] / i["preco_de"] if i.get("preco_de") else 0
            if (i.get("promo") or desc >= lim_alt) and chave(i) <= chave(escolhido):
                motivos.append("em promoção: " + (i.get("promo") or f"de R$ {i.get('preco_de')} por R$ {i['preco']}"))
            if motivos:
                alternativas.append({"sku": i.get("sku"), "nome": i.get("nome"), "preco": i["preco"],
                                     "preco_unit": i["preco_unit"], "url": i.get("url"), "motivos": motivos})
        alternativas.sort(key=lambda a: a["preco_unit"] or math.inf)

    # promoção real x histórico
    hist = []
    for h in e.get("historico", []):  # do CSV pode vir como texto ("5,20")
        try:
            v = _num(str(h.get("preco_unit") or "").strip())
        except ValueError:
            continue
        if v > 0:
            hist.append(v)
    analise_hist = None
    if escolhido and escolhido["preco_unit"] and len(hist) >= 2:
        med = statistics.median(hist)
        var = escolhido["preco_unit"] / med - 1
        lim = e.get("limiar_promo_historico", 0.10)
        analise_hist = {"mediana_historica": round(med, 4), "variacao_pct": round(var * 100, 1),
                        "status": "abaixo do normal" if var <= -lim else
                                  "acima do normal" if var >= lim else "normal"}

    # quantidade da lista é em pacotes do tamanho alvo; converte para o pacote escolhido
    qtd = e.get("quantidade", 1)
    qtd_carrinho = qtd
    if escolhido and alvo and escolhido.get("tamanho_total") and escolhido.get("unidade_base") == alvo[1]:
        qtd_carrinho = max(1, math.ceil(round(qtd * alvo[0] / escolhido["tamanho_total"], 3)))

    print(json.dumps({
        "produto": prod.get("id"),
        "regra": regra,
        "escolhido": None if not escolhido else {
            k: escolhido.get(k) for k in ("sku", "nome", "marca", "preco", "preco_de", "promo", "url",
                                          "preco_unit", "unidade_base", "leve_n", "em_promo")},
        "quantidade_carrinho": qtd_carrinho if escolhido else 0,
        "justificativa": justificativa or "nenhum candidato elegível",
        "substituicao": bool(escolhido and pref and not escolhido["eh_preferida"]),
        "marca_evitada_por_falta_de_opcao": bool(escolhido and usou_evitar),
        "alternativas_que_valem": alternativas[:3],
        "analise_historico": analise_hist,
        "descartados": descartados,
        "sem_tamanho_alvo": [i["nome"] for i in validos if not i["no_tamanho"]][:5],
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
