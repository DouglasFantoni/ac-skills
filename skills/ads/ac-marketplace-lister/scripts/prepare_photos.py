#!/usr/bin/env python3
"""Prepara fotos para o file_upload do Claude in Chrome (limite ~3,8 MB por chamada).

Uso:  python3 -I prepare_photos.py SAIDA_DIR foto1.jpg foto2.jpg ...   (ordem = ordem de upload; a 1a é a capa)
Saída: imprime JSON com os lotes ("batches"), cada um com soma <= 3,6 MB, na mesma ordem (caminhos absolutos).
Requer Pillow visível para `python3 -I` (instalação do sistema, não `pip --user`).
Estratégia (sem perder qualidade primeiro):
  1. Foto JPEG/PNG/WEBP que cabe no limite é copiada como está (ORIGINAL, com a extensão do formato real);
     outros formatos são convertidos para JPEG.
  2. Arquivos são agrupados em lotes sequenciais; cada lote vira UMA chamada de file_upload
     (o Facebook acumula as fotos, até 10).
  3. Só se UMA foto sozinha passar de 3,6 MB: recomprime JPEG com qualidade 95 -> 90 -> 85
     (mesma resolução); se ainda passar, reduz o lado maior para 3000 px e depois 2400 px.
Copia/gera os arquivos em SAIDA_DIR (use uma pasta no diretório de trabalho do Claude, que o file_upload aceita).
SAIDA_DIR não pode conter as fotos de entrada: os originais nunca são sobrescritos.
Sai com erro se alguma foto não couber no limite nem depois de recomprimida.
"""
import json, os, shutil, sys
from PIL import Image, ImageOps

LIMITE = int(3.6 * 1024 * 1024)
MANTER = {"JPEG": "jpg", "MPO": "jpg", "PNG": "png", "WEBP": "webp"}

def comprimir(src, dst):
    """Grava src como JPEG em dst. Devolve False se não couber no limite."""
    im = ImageOps.exif_transpose(Image.open(src))
    if im.mode in ("RGBA", "LA", "P"):  # transparência vira branco, não preto
        im = im.convert("RGBA")
        fundo = Image.new("RGBA", im.size, "white")
        im = Image.alpha_composite(fundo, im)
    im = im.convert("RGB")
    for lado in (None, 3000, 2400):
        base = im
        if lado and max(im.size) > lado:
            r = lado / max(im.size)
            base = im.resize((round(im.width * r), round(im.height * r)), Image.LANCZOS)
        for q in (95, 90, 85):
            base.save(dst, "JPEG", quality=q, optimize=True)
            if os.path.getsize(dst) <= LIMITE:
                return True
    return False

def main():
    if len(sys.argv) < 3:
        sys.exit("Uso: python3 -I prepare_photos.py SAIDA_DIR foto1.jpg [foto2.jpg ...]")
    out, files = os.path.realpath(sys.argv[1]), sys.argv[2:]
    for f in files:
        if not os.path.isfile(f):
            sys.exit(f"Foto não encontrada: {f}")
        if os.path.dirname(os.path.realpath(f)) == out:
            sys.exit("SAIDA_DIR não pode ser a pasta das fotos de entrada (sobrescreveria os originais).")
    os.makedirs(out, exist_ok=True)
    prontos = []
    for i, f in enumerate(files, 1):
        with Image.open(f) as im:
            ext = MANTER.get(im.format)
        if ext and os.path.getsize(f) <= LIMITE:
            dst = os.path.join(out, f"{i:02d}.{ext}")
            shutil.copyfile(f, dst)          # original, sem perda
        else:
            dst = os.path.join(out, f"{i:02d}.jpg")
            if not comprimir(f, dst):
                sys.exit(f"Não coube em 3,6 MB nem recomprimida: {f}")
        prontos.append(dst)
    lotes, atual, soma = [], [], 0
    for p in prontos:
        s = os.path.getsize(p)
        if atual and soma + s > LIMITE:
            lotes.append(atual); atual, soma = [], 0
        atual.append(p); soma += s
    if atual:
        lotes.append(atual)
    print(json.dumps({"batches": lotes}, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
