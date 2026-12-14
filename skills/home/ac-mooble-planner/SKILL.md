---
name: "ac-mooble-planner"
description: "Cria e edita layouts no Mooble Planner (planner.mooble.com) via Claude in Chrome: cômodos, paredes, divisórias, portas, janelas e móveis redimensionáveis."
metadata:
  category: home
  visibility: private
  version: 0.1.0
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/home/ac-mooble-planner/`). Nunca edite a cópia instalada no agente: altere no repo, commite e rode `acs update`.

# Mooble Planner

Automatiza o editor do Mooble Planner injetando a biblioteca `mb` (seção Biblioteca) na página via Claude in Chrome (`javascript_tool`). A API é interna e não documentada: confira sempre o resultado.

## Regras

- **Nunca altere um projeto existente sem pedir confirmação.** Para testes, use um projeto separado. São projetos reais, nunca de teste: {{AC_MOOBLE_PROJETOS_REAIS}}.
- Prefira **móveis redimensionáveis** (`mb.searchResizable`): as medidas reais quase nunca batem com o catálogo. Itens "Editável" (Arte Cas, Primavera, Castro, Belmax, Luciane, Prati) costumam variar só a largura; Henn e Kappesberg são fixos. Portas e janelas variam largura e altura.
- Respeite a faixa (`range` da busca) no `mb.resize`: fora dela o editor ignora sem erro, então confira o `ok` devolvido.
- Desligue a colisão (`mb.setCollision(id,false)`) dos módulos posicionados para o usuário poder ajustar à mão depois.
- `mb.clear()`, `mb.remove` e `mb.removeWall` apagam sem perguntar: em projeto existente, só com confirmação explícita.
- Nunca digite senhas. Não tente contornar o filtro de saída do Chrome: devolva só os campos necessários.
- Se o Chrome não aparecer em `tabs_context_mcp`, use `list_connected_browsers`/`select_browser` (o navegador pode ter o nome do computador do usuário). Não misture clique e navegação para outro site no mesmo `browser_batch`.
- Ao tirar quantidades de peças para corte, liste tudo com `mb.list({ includeCeiling: true })` (todas as paredes, pais, tampos, laterais, bases) e use a skill `ac-gasometro-plano-de-corte`; o Mooble é a fonte da verdade e as medidas devem ser conferidas com trena.
- Pergunte as medidas internas do cômodo, posição de portas/janelas (distância do canto) e altura dos peitoris se o usuário não informar.

## Fluxo

1. `tabs_context_mcp`; abrir o projeto em `/br/projeto/<slug>/editar` (ou criar um novo pela UI). Esperar ~8 s.
2. Injetar o código da seção **Biblioteca** com `javascript_tool` e rodar `await mb.init()` (deve retornar `true`). Após recarregar a página, injetar de novo.
3. Cômodo:
   - Retangular/L/chanfrado: `mb.setRoom(w, d, h, layoutId, extra)` (medidas internas). Presets: `layout-square` (width,height) · `layout-corner-{nw,ne,se,sw}` (+cogWidth,cogHeight; width/height sem o dente) · `layout-cut-*` (+oblique) · `layout-corner-cut-*`.
   - Formato livre: `mb.setPolygon([[x,y],...], {thickness:150})` — vértices no **eixo** das paredes (interno/2 + espessura/2), sentido **horário** começando no canto superior-esquerdo (1ª parede = wallA, fundo).
   - Divisórias: `mb.addWall([x1,y1],[x2,y2], {thickness:100})` — conecta automaticamente em cantos ou no meio de paredes (T). Isso pode dividir/renomear segmentos: releia `mb.walls()` depois.
   - Ajustes: `moveJoint`, `setWallHeight`, `setWallThickness`, `removeWall`.
   - **Pé-direito**: `setWallHeight` muda só as paredes; o teto segue a altura do pavimento. Ajuste também o pavimento com o comando `ChangeLevelProperties {id:0, name:'1', height, floorThickness:0}` (achar a classe pelo scan de nomes; vai dentro de um `CommandCollection` na UI) ou pela UI: Layout → Configuração de andares → Altura (em metros, vírgula) → Salvar. `ModifyLayout` com `levels[0].height` NÃO funciona.
   - **Recuo/nicho** numa parede: inclua o dente no `setPolygon` (nicho de largura L e profundidade P, parede de espessura t, fundo em y=Y, com a = (L+t)/2: …[-a,Y],[-a,Y+P],[a,Y+P],[a,Y]…). A parede do fundo do nicho recebe as prateleiras.
   - **Ressaltos, vigas, pilares, enchimentos**: use "Coluna 10" (Decoração, `a0e4b1a2-b43b-4797-927d-49dc1e6dc5ed`), redimensionável nas 3 medidas; reparent para a parede e posicione com `move`.
4. Aberturas: `id = await mb.insert(specId)` → `mb.placeOpening(id, wallId, s, peitoril, {w, h})` (`s` = distância do início da parede até o centro do vão). O editor encaixa na face da parede e recorta o vão.
5. Móveis: `mb.row(wallId, [{specId, w, z, gap}])` para fileiras a partir do canto; `mb.placeAt(id, wallId, s, z)` para itens avulsos (z>0 faz reparent para a parede automaticamente: aéreos, tampos, prateleiras). Itens soltos: `mb.move/rotate`.
6. Verificar: `mb.list({ includeCeiling: true })` (o padrão omite o que está com z ≥ 2000), `mb.walls()` e screenshot (botão 2D/3D em (267,40)). Se o canvas congelar (erro do Renderer no console), salvar e recarregar: o modelo fica íntegro.
7. Salvar: botão **Salvar** (186,40) → toast "Projeto salvo". Recarregar e conferir a persistência ao final.

## Itens úteis do catálogo

- Prateleira MDF: "Prateleira Editável 25mm (PE27-25)" Arte Cas, `07bf5eda-cf4e-437f-ae60-705afeabc756` — largura 10–2740, profundidade 10–1840, espessura fixa 25.
- Volume genérico (pilar/viga/ressalto): "Coluna 10", `a0e4b1a2-b43b-4797-927d-49dc1e6dc5ed`.
- Prateleiras abaixo de um ressalto: topo da prateleira = base do ressalto (z = base − 25). Acima dele, largura = vão − ressalto, encostada no lado livre.

## Coordenadas

mm; origem no centro do piso; x → direita; y+ → parede do fundo (A); z = base do módulo; posição = centro do módulo. Rotação em graus (frente para dentro: A 0, B −90, C 180, D 90; em polígonos `placeAt` calcula sozinho). `mb.walls()` dá start/end/dir/normal/len de cada parede.

## Referência interna (para depurar)

- Comandos: `commands.execute(cmd, cb)`; enum `commands.CommandType`. Paredes: `ModifyLayout {model, moveChildren:false}` com `env.layout.getModel()` clonado e `joints[].position` como `Vector2` real (senão `j.position.clone is not a function`). Outros: `SetWallThickness/Width/Height/Lowered {wallId, ...}`, `RemoveWall {wallId}`.
- Módulos: `Module3DState` (posição/rotação/colisão), `SetModuleDimension {position:null, dimension:Vector3}`, `AddModule/RemoveModule`. Pai `'1'` = piso (z travado em 0); `'wallX'` = parede.
- Catálogo: `catalog.mooble.com/api/explorer/v2` (pin/exclude reaproveitados das requisições da UI); spec `/api/explorer/GetSpec/{id}`.
- `m.spec.name` e `strongCollision` são observables Knockout → `ko.unwrap`.

## Biblioteca

```js
delete window.mb;
(() => {
  const WANT = ['AddModule', 'Module3DState', 'RemoveModule', 'SetRoomLayout', 'CommandCollection', 'SetModuleDimension', 'SetMaterial', 'SetCustomization', 'ModifyLayout', 'SetLayout', 'RemoveWall', 'SetWallThickness', 'SetWallWidth', 'SetWallHeight', 'SetWallLowered'];
  const C = {}; const seen = new Set();
  const scan = (o, depth) => {
    if (!o || depth > 3 || seen.has(o)) return; seen.add(o);
    if (typeof o === 'function' && WANT.includes(o.name) && !C[o.name]) C[o.name] = o;
    let ks = []; try { ks = Object.keys(o); } catch (e) { }
    for (const k of ks.slice(0, 400)) { let v; try { v = o[k]; } catch (e) { continue; } if (v && (typeof v === 'object' || typeof v === 'function')) scan(v, depth + 1); }
  };
  const fr = document.createElement('iframe'); document.body.appendChild(fr);
  const base = new Set(Object.getOwnPropertyNames(fr.contentWindow)); fr.remove();
  for (const k of Object.getOwnPropertyNames(window).filter(k => !base.has(k))) { let v; try { v = window[k]; } catch (e) { continue; } if (v && (typeof v === 'object' || typeof v === 'function')) scan(v, 0); }
  const CT = commands.CommandType;
  const exec = (cmd) => new Promise((res) => commands.execute(cmd, (...r) => res(r)));
  const mk = (Cls, fields) => Object.assign(new Cls(), fields);
  const v3 = (x, y, z) => new Vector3(x, y, z);
  const rad = (d) => d * Math.PI / 180;
  const deg = (r) => Math.round(r * 180 / Math.PI);
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const uid = (p) => p + Math.random().toString(36).slice(2, 8);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const LETTERS = 'ABCDEFGHIJKLMNOP';
  const mb = {
    __v: 3, classes: C, env: null, cam: null,
    WALL_ROT: { A: 0, B: -90, C: 180, D: 90 },
    async capture(Cls) {
      const P = Cls.prototype; let inst = null;
      const names = Object.getOwnPropertyNames(P).filter(n => n !== 'constructor' && typeof Object.getOwnPropertyDescriptor(P, n).value === 'function');
      const orig = {};
      names.forEach(n => { orig[n] = P[n]; P[n] = function (...a) { if (!inst) inst = this; return orig[n].apply(this, a); }; });
      window.dispatchEvent(new Event('resize'));
      for (let i = 0; i < 50 && !inst; i++) await sleep(100);
      names.forEach(n => { P[n] = orig[n]; });
      return inst;
    },
    async init() {
      if (!mb.env) mb.env = await mb.capture(Environment);
      if (!mb.cam) mb.cam = await mb.capture(Camera);
      if (!mb.env || !mb.cam) throw new Error('Environment/Camera não capturados — faça um scroll na cena e rode mb.init() de novo');
      const miss = WANT.filter(n => !C[n]);
      return miss.length ? 'ok, classes ausentes: ' + miss.join(',') : true;
    },
    _searchParams() {
      const e = performance.getEntriesByType('resource').map(x => x.name).filter(n => n.includes('/api/explorer/v2') && n.includes('pin=')).pop();
      const u = e ? new URL(e) : null;
      return { pin: u && u.searchParams.get('pin'), exclude: u && u.searchParams.get('exclude') };
    },
    async searchRaw(q, top = 50, extra = {}) {
      const { pin, exclude } = mb._searchParams();
      const u = new URL('https://catalog.mooble.com/api/explorer/v2');
      const p = { internal: 'Item', pin, search: q, client: 'mooble', exclude, $top: top, region: 'br', ...extra };
      Object.entries(p).forEach(([k, v]) => v != null && u.searchParams.set(k, v));
      const j = await (await fetch(u, { credentials: 'include' })).json();
      return (j.Output && j.Output.Specifications && j.Output.Specifications.Data) || [];
    },
    async search(q, top = 30, extra = {}) {
      return (await mb.searchRaw(q, top, extra)).map(s => {
        const P = s.Properties || {}; const d = P.Dimension; const ins = P.InsertDimension;
        const mn = ins && ins.Min, mx = ins && ins.Max;
        const rng = mn && mx ? { w: [mn.X, mx.X], d: [mn.Y, mx.Y], h: [mn.Z, mx.Z] } : null;
        return { id: s.Id, name: s.Name, brand: s.Brand && s.Brand.Name, type: s.Type, w: d && d.Width, d: d && d.Depth, h: d && d.Height, range: rng, resizable: !!(rng && (mx.X > mn.X || mx.Y > mn.Y || mx.Z > mn.Z)) };
      });
    },
    async searchResizable(q, top = 60) { return (await mb.search(q, top)).filter(s => s.resizable); },
    list({ includeCeiling = false } = {}) {
      return mb.env.modules.map(m => ({ id: m.id, name: String(ko.unwrap(m.spec && m.spec.name)), parent: m.getModel().parentId, x: Math.round(m.position.x), y: Math.round(m.position.y), z: Math.round(m.position.z), w: Math.round(m.dimension.x), d: Math.round(m.dimension.y), h: Math.round(m.dimension.z), rot: deg(m.rotation) })).filter(m => includeCeiling || m.z < 2000);
    },
    walls() {
      const L = mb.env.layout.getModel();
      return L.walls.map(w => {
        const s = L.joints.find(j => j.items.some(i => i.wallId === w.id && i.index === 0));
        const e = L.joints.find(j => j.items.some(i => i.wallId === w.id && i.index === 1));
        if (!s || !e) return { id: w.id, broken: true };
        const dx = e.position.x - s.position.x, dy = e.position.y - s.position.y, len = Math.hypot(dx, dy);
        const dir = { x: dx / len, y: dy / len };
        return { id: w.id, thickness: w.thickness, height: w.height, len: Math.round(len), start: { x: Math.round(s.position.x), y: Math.round(s.position.y) }, end: { x: Math.round(e.position.x), y: Math.round(e.position.y) }, dir, normal: { x: dir.y, y: -dir.x } };
      });
    },
    room() {
      const m = mb.env.layout.getModel(); const t = (m.walls[0] && m.walls[0].thickness) || 150;
      const xs = m.joints.map(j => j.position.x), ys = m.joints.map(j => j.position.y);
      return { joints: m.joints.map(j => [Math.round(j.position.x), Math.round(j.position.y)]), innerW: Math.round(Math.max(...xs) - Math.min(...xs) - t), innerD: Math.round(Math.max(...ys) - Math.min(...ys) - t) };
    },
    setRoom(w, d, h = 2750, layoutId = 'layout-square', extra = {}) {
      const measures = [{ id: 'width', value: w }, { id: 'height', value: d }, ...Object.entries(extra).map(([id, value]) => ({ id, value }))];
      return exec(mk(C.SetRoomLayout, { type: CT.setRoomLayout, layoutId, height: h, measures }));
    },
    _layout() { const L = clone(mb.env.layout.getModel()); L.joints.forEach(j => { j.position = new Vector2(j.position.x, j.position.y); }); return L; },
    async _apply(L) { L.advancedMode = true; await exec(mk(C.ModifyLayout, { type: CT.modifyLayout, model: L, moveChildren: false })); await sleep(700); },
    async setPolygon(pts, { thickness = 150, height } = {}) {
      const L = mb._layout(); const tpl = L.walls[0]; const n = pts.length;
      const wid = i => 'wall' + LETTERS[i]; const jids = pts.map((_, i) => uid('j' + i + '_'));
      L.walls = pts.map((_, i) => Object.assign(clone(tpl), { id: wid(i), thickness, height: height ?? tpl.height, measureId: null }));
      L.joints = pts.map((p, i) => ({ id: jids[i], position: new Vector2(p[0], p[1]), levelId: tpl.levelId, items: [{ wallId: wid((i - 1 + n) % n), index: 1 }, { wallId: wid(i), index: 0 }] }));
      L.floors[0].jointIds = jids; L.floors[0].holeIds = [];
      await mb._apply(L);
      return mb.walls().map(w => w.id);
    },
    async addWall(a, b, { thickness = 100, height } = {}) {
      const L = mb._layout(); const tpl = L.walls[0];
      const ends = w => [L.joints.find(j => j.items.some(i => i.wallId === w.id && i.index === 0)), L.joints.find(j => j.items.some(i => i.wallId === w.id && i.index === 1))];
      const ensure = (p) => {
        let j = L.joints.find(j => Math.hypot(j.position.x - p[0], j.position.y - p[1]) < 5); if (j) return j;
        j = { id: uid('j'), position: new Vector2(p[0], p[1]), levelId: tpl.levelId, items: [] };
        for (const w of [...L.walls]) {
          const [s, e] = ends(w); if (!s || !e) continue;
          const ax = s.position.x, ay = s.position.y, bx = e.position.x, by = e.position.y, len = Math.hypot(bx - ax, by - ay);
          const t = ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / len / len;
          const d = Math.abs((bx - ax) * (ay - p[1]) - (ax - p[0]) * (by - ay)) / len;
          if (t > 0.001 && t < 0.999 && d < w.thickness / 2 + 1) {
            j.position = new Vector2(ax + t * (bx - ax), ay + t * (by - ay));
            const nw = Object.assign(clone(w), { id: uid(w.id + '_'), measureId: null }); L.walls.push(nw);
            e.items.find(i => i.wallId === w.id && i.index === 1).wallId = nw.id;
            j.items.push({ wallId: w.id, index: 1 }, { wallId: nw.id, index: 0 });
            break;
          }
        }
        L.joints.push(j); return j;
      };
      const ja = ensure(a), jb = ensure(b); const id = uid('wallX');
      L.walls.push(Object.assign(clone(tpl), { id, thickness, height: height ?? tpl.height, measureId: null }));
      ja.items.push({ wallId: id, index: 0 }); jb.items.push({ wallId: id, index: 1 });
      await mb._apply(L);
      return id;
    },
    async moveJoint(x0, y0, x, y) {
      const L = mb._layout(); const j = L.joints.find(j => Math.hypot(j.position.x - x0, j.position.y - y0) < 5);
      if (!j) throw new Error('junta não encontrada'); j.position = new Vector2(x, y); await mb._apply(L);
    },
    removeWall(wallId) { return exec(mk(C.RemoveWall, { type: CT.removeWall, wallId })); },
    setWallThickness(wallId, thickness) { return exec(mk(C.SetWallThickness, { type: CT.setWallThickness, wallId, thickness })); },
    setWallLength(wallId, width) { return exec(mk(C.SetWallWidth, { type: CT.setWallWidth, wallId, width })); },
    setWallHeight(wallId, height) { return exec(mk(C.SetWallHeight, { type: CT.setWallHeight, wallId, height })); },
    setWallLowered(wallId, lowered) { return exec(mk(C.SetWallLowered, { type: CT.setWallLowered, wallId, lowered })); },
    insert(specId, { x, y, z = 0, rot = 0, timeout = 20000 } = {}) {
      return new Promise((res, rej) => {
        const before = new Set(mb.env.modules.map(m => m.id));
        const si = new SpecInserter(mb.env, new spaceFinders.EmptySpaceFinder(mb.env, mb.cam));
        si.insertById(specId);
        const t0 = Date.now();
        const iv = setInterval(async () => {
          const n = mb.env.modules.find(m => !before.has(m.id));
          if (n) { clearInterval(iv); if (rot) await mb.rotate(n.id, rot); if (x !== undefined) await mb.move(n.id, x, y, z); res(n.id); }
          else if (Date.now() - t0 > timeout) { clearInterval(iv); rej(new Error('timeout inserindo ' + specId)); }
        }, 200);
      });
    },
    move(id, x, y, z = 0) { return exec(mk(C.Module3DState, { type: CT.modulePosition, moduleId: id, position: v3(x, y, z), planeDepth: 0, ignoreRotationSnap: false, continuous: false })); },
    rotate(id, degrees) { return exec(mk(C.Module3DState, { type: CT.moduleRotation, moduleId: id, rotation: rad(degrees), planeDepth: 0, ignoreRotationSnap: false, continuous: false })); },
    setCollision(id, on) { return exec(mk(C.Module3DState, { type: CT.strongCollision, moduleId: id, strongCollision: on ? 1 : 0, ignoreRotationSnap: false, continuous: false })); },
    async resize(id, { w, d, h } = {}) {
      const m = mb.env.getModuleById(id);
      const want = { w: w ?? m.dimension.x, d: d ?? m.dimension.y, h: h ?? m.dimension.z };
      await exec(mk(C.SetModuleDimension, { type: CT.setModuleDimension, moduleId: id, position: null, dimension: v3(want.w, want.d, want.h) }));
      await sleep(300);
      const got = mb.env.getModuleById(id).dimension;
      const ok = Math.abs(got.x - want.w) < 1 && Math.abs(got.y - want.d) < 1 && Math.abs(got.z - want.h) < 1;
      return { ok, w: Math.round(got.x), d: Math.round(got.y), h: Math.round(got.z) };
    },
    remove(id) { return exec(mk(C.RemoveModule, { type: CT.removeModule, moduleId: id })); },
    async clear() { for (const m of mb.list()) await mb.remove(m.id); },
    undo() { return commands.undo(); }, redo() { return commands.redo(); },
    async reparent(id, parentId, parentPlaneIndex = 0) {
      const m = clone(mb.env.getModuleById(id).getModel());
      await mb.remove(id);
      m.parentId = parentId; m.parentPlaneIndex = parentPlaneIndex;
      m.position = v3(m.position.x, m.position.y, m.position.z);
      m.dimension = v3(m.dimension.x, m.dimension.y, m.dimension.z);
      await exec(mk(C.AddModule, { type: CT.addModule, model: m, touchPlane: false }));
      await sleep(400); return id;
    },
    async placeAt(id, wallId, s, z = 0, { elevate = false } = {}) {
      const w = mb.walls().find(w => w.id === wallId); if (!w) throw new Error('parede ' + wallId + '?');
      if (elevate || z > 0) { const m = mb.env.getModuleById(id); if (m.getModel().parentId !== wallId) await mb.reparent(id, wallId); }
      const d = mb.env.getModuleById(id).dimension.y; const k = w.thickness / 2 + d / 2;
      const x = w.start.x + w.dir.x * s + w.normal.x * k, y = w.start.y + w.dir.y * s + w.normal.y * k;
      const rot = Math.round(Math.atan2(w.normal.x, -w.normal.y) * 180 / Math.PI);
      await mb.rotate(id, rot); await mb.move(id, x, y, z);
      return { x: Math.round(x), y: Math.round(y), z, rot };
    },
    async placeOnWall(id, wall, offset = 0, z = 0) {
      const r = mb.room(); const m = mb.env.getModuleById(id); const d = m.dimension.y;
      if (z > 0 && m.getModel().parentId !== 'wall' + wall) await mb.reparent(id, 'wall' + wall);
      const pos = { A: { x: offset, y: r.innerD / 2 - d / 2 }, C: { x: offset, y: -r.innerD / 2 + d / 2 }, B: { x: r.innerW / 2 - d / 2, y: offset }, D: { x: -r.innerW / 2 + d / 2, y: offset } }[wall];
      await mb.rotate(id, mb.WALL_ROT[wall]); await mb.move(id, pos.x, pos.y, z);
      return { ...pos, rot: mb.WALL_ROT[wall] };
    },
    async row(wallId, items, { startGap = 0, z = 0 } = {}) {
      if (/^[ABCD]$/.test(wallId)) wallId = 'wall' + wallId;
      const w = mb.walls().find(x => x.id === wallId); let cursor = w.thickness / 2 + startGap; const ids = [];
      for (const it of items) {
        const id = await mb.insert(it.specId);
        if (it.w || it.d || it.h) await mb.resize(id, it);
        const mw = mb.env.getModuleById(id).dimension.x;
        await mb.placeAt(id, wallId, cursor + mw / 2, it.z ?? z);
        cursor += mw + (it.gap || 0); ids.push(id);
      }
      return ids;
    },
    async placeOpening(id, wallId, s, z = 0, { w, h } = {}) {
      if (/^[ABCD]$/.test(wallId)) wallId = 'wall' + wallId;
      if (w || h) await mb.resize(id, { w, h });
      await mb.reparent(id, wallId); await sleep(300);
      const W = mb.walls().find(x => x.id === wallId);
      const x = W.start.x + W.dir.x * s, y = W.start.y + W.dir.y * s;
      const rot = Math.round(Math.atan2(W.normal.x, -W.normal.y) * 180 / Math.PI);
      await mb.rotate(id, rot); await mb.move(id, x, y, z);
      return { x: Math.round(x), y: Math.round(y), z, rot };
    },
  };
  window.mb = mb;
  return 'mb v3: ' + Object.keys(C).join(',') + ' — rode: await mb.init()';
})();
```
