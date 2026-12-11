function init(graph) {
  const nState = {}, eState = {}, names = {}, adj = {};
  for (const n of graph.nodes) {
    nState[n.id] = 'idle';
    names[n.id] = n.label;
    adj[n.id] = [];
  }
  for (const e of graph.edges) {
    eState[e.id] = 'idle';
    adj[e.from].push({ to: e.to, w: e.weight, id: e.id });
    if (!graph.directed) adj[e.to].push({ to: e.from, w: e.weight, id: e.id });
  }
  for (const k of Object.keys(adj)) {
    adj[k].sort((a, b) => names[a.to].localeCompare(names[b.to], 'ru', { numeric: true }));
  }
  return { nState, eState, names, adj };
}

function markPath(nState, eState, parent, pEdge, end) {
  const path = [];
  let cur = end;
  while (cur) {
    path.push(cur);
    nState[cur] = 'path';
    if (pEdge[cur]) eState[pEdge[cur]] = 'path';
    cur = parent[cur];
  }
  return path.reverse();
}

export function runAlgorithm(graph, type, startId, endId) {
  if (!graph.nodes.length) return { ok: false, error: 'Добавьте вершины' };
  const start = graph.nodes.some((n) => n.id === startId) ? startId : graph.nodes[0].id;
  const end = graph.nodes.some((n) => n.id === endId) ? endId : null;

  if (type === 'dijkstra' && graph.edges.some((e) => e.weight < 0)) {
    return { ok: false, error: 'Алгоритм Дейкстры не работает с отрицательными весами' };
  }

  if (type === 'bfs') return { ok: true, steps: bfs(graph, start, end) };
  if (type === 'dfs') return { ok: true, steps: dfs(graph, start, end) };
  if (type === 'dijkstra') return { ok: true, steps: dijkstra(graph, start, end) };
  return { ok: false, error: 'Неизвестный алгоритм' };
}

function bfs(graph, start, end) {
  const { nState, eState, names, adj } = init(graph);
  const steps = [], q = [start], vis = new Set([start]), par = {}, pEdge = {};
  const add = (text) => steps.push({
    nodes: { ...nState }, edges: { ...eState }, text,
    info: 'Очередь: ' + (q.length ? q.map((id) => names[id]).join(', ') : 'пусто')
  });

  nState[start] = 'queue';
  add(`Начинаем поиск в ширину с вершины ${names[start]}`);

  while (q.length) {
    const u = q.shift();
    nState[u] = 'active';
    add(`Проверяем вершину ${names[u]}`);
    if (end && u === end) { nState[u] = 'done'; break; }

    for (const e of adj[u]) {
      if (!vis.has(e.to)) {
        vis.add(e.to);
        par[e.to] = u;
        pEdge[e.to] = e.id;
        q.push(e.to);
        nState[e.to] = 'queue';
        eState[e.id] = 'tree';
        add(`Добавили соседа ${names[e.to]}`);
      }
    }
    nState[u] = 'done';
  }

  if (end && vis.has(end)) {
    const p = markPath(nState, eState, par, pEdge, end);
    add(`Путь: ${p.map((id) => names[id]).join(' -> ')}`);
  } else if (end) {
    add(`Вершина ${names[end]} недостижима`);
  } else {
    add(`Готово! Посещено вершин: ${vis.size}`);
  }
  return steps;
}

function dfs(graph, start, end) {
  const { nState, eState, names, adj } = init(graph);
  const steps = [], st = [{ id: start, from: null, edge: null }], vis = new Set(), par = {}, pEdge = {};
  const add = (text) => steps.push({
    nodes: { ...nState }, edges: { ...eState }, text,
    info: 'Стек: ' + (st.length ? st.map((x) => names[x.id]).join(', ') : 'пусто')
  });

  nState[start] = 'queue';
  add(`Начинаем поиск в глубину с вершины ${names[start]}`);

  while (st.length) {
    const item = st.pop(), u = item.id;
    if (vis.has(u)) continue;
    vis.add(u);
    if (item.from) {
      par[u] = item.from;
      pEdge[u] = item.edge;
      eState[item.edge] = 'tree';
    }
    nState[u] = 'active';
    add(`Зашли в вершину ${names[u]}`);
    if (end && u === end) { nState[u] = 'done'; break; }

    for (const e of [...adj[u]].reverse()) {
      if (!vis.has(e.to)) {
        st.push({ id: e.to, from: u, edge: e.id });
        if (nState[e.to] === 'idle') nState[e.to] = 'queue';
        add(`Положили в стек: ${names[e.to]}`);
      }
    }
    nState[u] = 'done';
  }

  if (end && vis.has(end)) {
    const p = markPath(nState, eState, par, pEdge, end);
    add(`Путь: ${p.map((id) => names[id]).join(' -> ')}`);
  } else if (end) {
    add(`Вершина ${names[end]} недостижима`);
  } else {
    add(`Готово! Посещено вершин: ${vis.size}`);
  }
  return steps;
}

function dijkstra(graph, start, end) {
  const { nState, eState, names, adj } = init(graph);
  const steps = [], dist = {}, par = {}, pEdge = {}, done = new Set();
  for (const n of graph.nodes) dist[n.id] = Infinity;
  dist[start] = 0;
  nState[start] = 'queue';

  const infoText = () => graph.nodes
    .map((n) => `${names[n.id]}: ${dist[n.id] === Infinity ? '∞' : dist[n.id]}`)
    .join('\n');

  const add = (text) => steps.push({ nodes: { ...nState }, edges: { ...eState }, text, info: infoText() });

  add(`Старт в вершине ${names[start]}`);

  while (done.size < graph.nodes.length) {
    let u = null, best = Infinity;
    for (const n of graph.nodes) if (!done.has(n.id) && dist[n.id] < best) { best = dist[n.id]; u = n.id; }
    if (!u) break;

    nState[u] = 'active';
    if (pEdge[u]) eState[pEdge[u]] = 'tree';
    add(`Выбрали вершину ${names[u]} (${dist[u]})`);
    if (end && u === end) { done.add(u); nState[u] = 'done'; break; }

    for (const e of adj[u]) {
      if (done.has(e.to)) continue;
      const old = eState[e.id];
      eState[e.id] = 'check';
      if (dist[u] + e.w < dist[e.to]) {
        dist[e.to] = dist[u] + e.w;
        par[e.to] = u;
        pEdge[e.to] = e.id;
        nState[e.to] = 'queue';
        add(`До вершины ${names[e.to]} теперь ${dist[e.to]}`);
      }
      eState[e.id] = old;
    }
    done.add(u);
    nState[u] = 'done';
  }

  if (end && dist[end] < Infinity) {
    const p = markPath(nState, eState, par, pEdge, end);
    add(`Кратчайший путь: ${p.map((id) => names[id]).join(' -> ')} (вес ${dist[end]})`);
  } else if (end) {
    add(`Вершина ${names[end]} недостижима`);
  } else {
    add('Готово!');
  }
  return steps;
}