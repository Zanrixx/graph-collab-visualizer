import { runAlgorithm } from './algorithms.js';

const $ = (id) => document.getElementById(id);
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
const R = 28;

const NODE_COLORS = {
  idle: ['#fff', '#64748b'],
  queue: ['#dbeafe', '#2563eb'],
  active: ['#fef3c7', '#d97706'],
  done: ['#d1fae5', '#059669'],
  path: ['#ede9fe', '#7c3aed']
};

const EDGE_COLORS = { idle: '#94a3b8', check: '#d97706', tree: '#059669', path: '#7c3aed' };

const graph = {
  directed: false,
  nodes: [
    { id: 'n1', label: '1', x: 180, y: 170 },
    { id: 'n2', label: '2', x: 390, y: 120 },
    { id: 'n3', label: '3', x: 380, y: 320 },
    { id: 'n4', label: '4', x: 600, y: 210 }
  ],
  edges: [
    { id: 'e1', from: 'n1', to: 'n2', weight: 4 },
    { id: 'e2', from: 'n1', to: 'n3', weight: 2 },
    { id: 'e3', from: 'n2', to: 'n3', weight: 1 },
    { id: 'e4', from: 'n2', to: 'n4', weight: 5 },
    { id: 'e5', from: 'n3', to: 'n4', weight: 8 }
  ]
};

let nextIdx = 4;
let tool = 'select';
let startId = 'n1';
let endId = '';
let dragNode = null;
let dragMoved = false;
let edgeFrom = null;
let mouse = null;

let steps = [];
let stepIdx = 0;
let timer = null;

let revision = -1;
let ready = false;
let saving = false;
let saveAgain = false;
let polling = false;
let applyingRemote = false;
let remoteCursors = [];
let cursorVisible = false;

const userId = Math.random().toString(36).slice(2);
const suggestedName = `Участник ${Math.floor(Math.random() * 90 + 10)}`;
const userName = (localStorage.getItem('graph-name') ||
  prompt('Как вас называть на общей доске?', suggestedName) || suggestedName)
  .trim().slice(0, 20);
localStorage.setItem('graph-name', userName);

function pingParticipant() {
  fetch('/api/participants', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: userId, name: userName })
  }).catch(() => {});
}

async function updateParticipants() {
  try {
    const response = await fetch('/api/participants');
    if (!response.ok) return;
    const users = await response.json();
    $('participants-title').textContent = `Участники (${users.length})`;
    const list = $('participants-list');
    list.replaceChildren();
    users.forEach((user) => {
      const item = document.createElement('li');
      item.textContent = user.name + (user.id === userId ? ' (вы)' : '');
      list.append(item);
    });
  } catch {  }
}

function applyGraph(data) {
  applyingRemote = true;
  graph.directed = data.directed;
  graph.nodes = data.nodes;
  graph.edges = data.edges;
  nextIdx = Math.max(0, ...graph.nodes.map((n) => Number(n.label) || 0));
  $('directed').checked = graph.directed;
  updateSelects();
  resetAlgo();
  applyingRemote = false;
}

function syncGraph() {
  if (!ready || applyingRemote) return;
  saveAgain = true;
  if (saving) return;

  saving = true;
  (async () => {
    while (saveAgain) {
      saveAgain = false;
      const response = await fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ graph })
      });
      if (!response.ok) throw new Error('Ошибка сохранения');
      revision = (await response.json()).revision;
    }
  })().catch(() => {}).finally(() => { saving = false; });
}

async function pollSharedBoard() {
  if (polling) return;
  polling = true;
  try {
    const response = await fetch('/api/state');
    if (!response.ok) throw new Error('Сервер недоступен');
    const data = await response.json();

    if (!ready) {
      if (data.graph) {
        applyGraph(data.graph);
        revision = data.revision;
      }
      ready = true;
      if (!data.graph) syncGraph();
    } else if (!saving && data.graph && data.revision > revision) {
      revision = data.revision;
      applyGraph(data.graph);
    }
  } catch {

  } finally {
    polling = false;
  }
}

function sendCursor() {
  if (!cursorVisible || !mouse) return;
  const action = dragNode ? `двигает вершину ${dragNode.label}`
    : edgeFrom ? 'создаёт ребро'
    : tool === 'node' ? 'добавляет вершину'
    : tool === 'edge' ? 'добавляет ребро'
    : tool === 'delete' ? 'удаляет элемент' : '';

  fetch('/api/cursors', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: userId, name: userName,
      x: mouse.x / canvas.width, y: mouse.y / canvas.height,
      action
    })
  }).catch(() => {});
}

function hideCursor() {
  cursorVisible = false;
  fetch('/api/cursors', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: userId, visible: false })
  }).catch(() => {});
}

async function pollCursors() {
  try {
    const response = await fetch(`/api/cursors?id=${userId}`);
    const users = await response.json();
    if (JSON.stringify(users) !== JSON.stringify(remoteCursors)) {
      remoteCursors = users;
      draw();
    }
  } catch {  }
}

function cursorColor(id) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return `hsl(${Math.abs(hash) % 360}, 70%, 42%)`;
}

function drawCursors() {
  for (const c of remoteCursors) {
    const x = c.x * canvas.width;
    const y = c.y * canvas.height;
    const color = cursorColor(c.id);
    const label = c.action ? `${c.name}: ${c.action}` : c.name;

    ctx.save();
    ctx.fillStyle = color;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 2, y + 18);
    ctx.lineTo(x + 7, y + 14);
    ctx.lineTo(x + 12, y + 24);
    ctx.lineTo(x + 17, y + 21);
    ctx.lineTo(x + 12, y + 12);
    ctx.lineTo(x + 19, y + 11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.font = 'bold 12px Arial';
    const width = ctx.measureText(label).width + 12;
    const labelX = Math.max(4, Math.min(x + 17, canvas.width - width - 4));
    const labelY = Math.min(y + 18, canvas.height - 26);
    ctx.fillStyle = color;
    ctx.fillRect(labelX, labelY, width, 22);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, labelX + 6, labelY + 11);
    ctx.restore();
  }
}

function edgePoints(e) {
  const a = graph.nodes.find((n) => n.id === e.from);
  const b = graph.nodes.find((n) => n.id === e.to);
  if (!a || !b) return null;
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
  const curved = graph.directed && graph.edges.some((x) => x.from === e.to && x.to === e.from);

  if (!curved) {
    return {
      curved: false,
      x1: a.x + (dx / d) * R, y1: a.y + (dy / d) * R,
      x2: b.x - (dx / d) * (R + 2), y2: b.y - (dy / d) * (R + 2),
      lx: (a.x + b.x) / 2, ly: (a.y + b.y) / 2,
      ang: Math.atan2(dy, dx)
    };
  }

  const cx = (a.x + b.x) / 2 + (-dy / d) * 44;
  const cy = (a.y + b.y) / 2 + (dx / d) * 44;
  const d2 = Math.hypot(b.x - cx, b.y - cy) || 1;
  const x2 = b.x - ((b.x - cx) / d2) * (R + 2);
  const y2 = b.y - ((b.y - cy) / d2) * (R + 2);
  return {
    curved: true, x1: a.x, y1: a.y, x2, y2, cx, cy,
    lx: 0.25 * a.x + 0.5 * cx + 0.25 * x2,
    ly: 0.25 * a.y + 0.5 * cy + 0.25 * y2,
    ang: Math.atan2(b.y - cy, b.x - cx)
  };
}

function findNode(x, y) {
  return [...graph.nodes].reverse().find((n) => Math.hypot(x - n.x, y - n.y) <= R + 3) || null;
}

function lineDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
  if (!l2) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function findEdge(x, y) {
  for (let i = graph.edges.length - 1; i >= 0; i--) {
    const e = graph.edges[i], p = edgePoints(e);
    if (!p) continue;
    if (Math.hypot(x - p.lx, y - p.ly) <= 16) return e;
    if (!p.curved && lineDist(x, y, p.x1, p.y1, p.x2, p.y2) <= 8) return e;
    if (p.curved) {
      let px = p.x1, py = p.y1;
      for (let s = 1; s <= 10; s++) {
        const t = s / 10, mt = 1 - t;
        const nx = mt * mt * p.x1 + 2 * mt * t * p.cx + t * t * p.x2;
        const ny = mt * mt * p.y1 + 2 * mt * t * p.cy + t * t * p.y2;
        if (lineDist(x, y, px, py, nx, ny) <= 8) return e;
        px = nx; py = ny;
      }
    }
  }
  return null;
}

function draw() {
  ctx.fillStyle = '#fafafa';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const cur = steps.length ? steps[stepIdx] : null;

  for (const e of graph.edges) {
    const p = edgePoints(e);
    if (!p) continue;
    const st = cur?.edges[e.id] || 'idle';
    const color = EDGE_COLORS[st] || EDGE_COLORS.idle;

    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = st === 'idle' ? 2.5 : 4;
    ctx.beginPath();
    if (!p.curved) { ctx.moveTo(p.x1, p.y1); ctx.lineTo(p.x2, p.y2); }
    else { ctx.moveTo(p.x1, p.y1); ctx.quadraticCurveTo(p.cx, p.cy, p.x2, p.y2); }
    ctx.stroke();

    if (graph.directed) {
      ctx.beginPath();
      ctx.moveTo(p.x2, p.y2);
      ctx.lineTo(p.x2 - 12 * Math.cos(p.ang - 0.5), p.y2 - 12 * Math.sin(p.ang - 0.5));
      ctx.lineTo(p.x2 - 12 * Math.cos(p.ang + 0.5), p.y2 - 12 * Math.sin(p.ang + 0.5));
      ctx.closePath();
      ctx.fill();
    }

    const txt = String(e.weight);
    ctx.font = 'bold 14px Arial';
    const w = Math.max(26, ctx.measureText(txt).width + 12);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.fillRect(p.lx - w / 2, p.ly - 12, w, 24);
    ctx.strokeRect(p.lx - w / 2, p.ly - 12, w, 24);
    ctx.fillStyle = '#222';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, p.lx, p.ly);
  }

  if (edgeFrom && mouse) {
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(edgeFrom.x, edgeFrom.y);
    ctx.lineTo(mouse.x, mouse.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  for (const n of graph.nodes) {
    const [bg, br] = NODE_COLORS[cur?.nodes[n.id] || 'idle'];
    ctx.beginPath();
    ctx.arc(n.x, n.y, R, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = edgeFrom?.id === n.id ? 3.5 : 2.5;
    ctx.strokeStyle = edgeFrom?.id === n.id ? '#2563eb' : br;
    ctx.stroke();

    ctx.fillStyle = '#222';
    ctx.font = 'bold 16px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(n.label, n.x, n.y);

    ctx.font = 'bold 13px Arial';
    if (startId === n.id) { ctx.fillStyle = '#059669'; ctx.fillText('старт', n.x, n.y - R - 10); }
    if (endId === n.id) {
      ctx.fillStyle = '#db2777';
      ctx.fillText('финиш', n.x, startId === n.id ? n.y + R + 12 : n.y - R - 10);
    }
  }

  drawCursors();
}

function updateSelects() {
  const s = $('start-sel'), e = $('end-sel');
  s.innerHTML = '';
  e.innerHTML = '<option value="">Нет</option>';
  for (const n of graph.nodes) {
    s.add(new Option(n.label, n.id));
    e.add(new Option(n.label, n.id));
  }
  if (!graph.nodes.some((n) => n.id === startId)) startId = graph.nodes[0]?.id || '';
  if (!graph.nodes.some((n) => n.id === endId)) endId = '';
  s.value = startId;
  e.value = endId;
}

function updateUI() {
  const locked = steps.length > 0;
  document.querySelectorAll('.tool').forEach((b) => (b.disabled = locked));
  ['directed', 'clear-btn', 'algo', 'start-sel', 'end-sel'].forEach((id) => ($(id).disabled = locked));

  const algo = $('algo').value;
  $('warn').classList.add('hidden');
  if (algo === 'dijkstra' && graph.edges.some((e) => e.weight < 0)) {
    $('warn').textContent = 'Алгоритм Дейкстры не работает с отрицательными весами.';
    $('warn').classList.remove('hidden');
  }

  if (!locked) {
    $('play-btn').textContent = 'Запуск';
    $('prev-btn').disabled = true;
    $('next-btn').disabled = true;
    $('reset-btn').disabled = true;
    $('step-count').textContent = 'Шаг 0 / 0';
    $('step-text').textContent = 'Нажмите «Запуск» для старта.';
    $('algo-info').textContent = '';
  } else {
    const s = steps[stepIdx];
    $('play-btn').textContent = timer ? 'Пауза' : 'Дальше';
    $('prev-btn').disabled = stepIdx <= 0;
    $('next-btn').disabled = stepIdx >= steps.length - 1;
    $('reset-btn').disabled = false;
    $('step-count').textContent = `Шаг ${stepIdx + 1} / ${steps.length}`;
    $('step-text').textContent = s.text;
    $('algo-info').textContent = s.info;
  }
  draw();
}

function stopTimer() {
  if (timer) { clearInterval(timer); timer = null; }
}

function resetAlgo() {
  stopTimer();
  steps = [];
  stepIdx = 0;
  updateUI();
}

document.querySelectorAll('.tool').forEach((b) => {
  b.onclick = () => {
    tool = b.dataset.tool;
    edgeFrom = null;
    document.querySelectorAll('.tool').forEach((x) => x.classList.toggle('active', x === b));
    draw();
  };
});

$('directed').onchange = () => {
  graph.directed = $('directed').checked;
  if (!graph.directed) {
    const seen = new Set();
    graph.edges = graph.edges.filter((e) => {
      const k = e.from < e.to ? `${e.from}-${e.to}` : `${e.to}-${e.from}`;
      return seen.has(k) ? false : (seen.add(k), true);
    });
  }
  draw();
  syncGraph();
};

$('clear-btn').onclick = () => {
  graph.nodes = [];
  graph.edges = [];
  nextIdx = 0;
  updateSelects();
  updateUI();
  syncGraph();
};

$('algo').onchange = updateUI;
$('start-sel').onchange = () => { startId = $('start-sel').value; draw(); };
$('end-sel').onchange = () => { endId = $('end-sel').value; draw(); };

$('play-btn').onclick = () => {
  if (!steps.length) {
    const res = runAlgorithm(graph, $('algo').value, startId, endId);
    if (!res.ok) {
      $('warn').textContent = res.error;
      $('warn').classList.remove('hidden');
      return;
    }
    steps = res.steps;
    stepIdx = 0;
  } else if (timer) {
    stopTimer();
    return updateUI();
  } else if (stepIdx >= steps.length - 1) {
    stepIdx = 0;
  }

  if (steps.length > 1) {
    timer = setInterval(() => {
      if (stepIdx < steps.length - 1) stepIdx++;
      else stopTimer();
      updateUI();
    }, 700);
  }
  updateUI();
};

$('prev-btn').onclick = () => { stopTimer(); if (stepIdx > 0) stepIdx--; updateUI(); };
$('next-btn').onclick = () => { stopTimer(); if (stepIdx < steps.length - 1) stepIdx++; updateUI(); };
$('reset-btn').onclick = resetAlgo;

function pos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: Math.round(e.clientX - r.left), y: Math.round(e.clientY - r.top) };
}

canvas.onmousedown = (e) => {
  if (steps.length) return;
  const p = pos(e);
  const n = findNode(p.x, p.y);
  const edge = n ? null : findEdge(p.x, p.y);

  if (tool === 'select') {
    if (n) { dragNode = n; dragMoved = false; }
    else if (edge) {
      const val = prompt('Новый вес ребра:', String(edge.weight));
      if (val !== null && Number.isFinite(Number(val))) { edge.weight = Number(val); updateUI(); syncGraph(); }
    }
  } else if (tool === 'node' && !n) {
    nextIdx++;
    graph.nodes.push({ id: `n_${Date.now()}_${nextIdx}`, label: String(nextIdx), x: p.x, y: p.y });
    updateSelects();
    draw();
    syncGraph();
  } else if (tool === 'edge') {
    if (!n) { edgeFrom = null; draw(); return; }
    if (!edgeFrom) { edgeFrom = n; draw(); }
    else if (edgeFrom.id !== n.id) {
      const exists = graph.edges.some((x) => graph.directed
        ? (x.from === edgeFrom.id && x.to === n.id)
        : ((x.from === edgeFrom.id && x.to === n.id) || (x.from === n.id && x.to === edgeFrom.id)));
      if (!exists) {
        const val = prompt('Вес ребра:', '1');
        if (val !== null) {
          const w = Number.isFinite(Number(val)) ? Number(val) : 1;
          graph.edges.push({ id: `e_${Date.now()}`, from: edgeFrom.id, to: n.id, weight: w });
          syncGraph();
        }
      }
      edgeFrom = null;
      updateUI();
    } else {
      edgeFrom = null;
      draw();
    }
  } else if (tool === 'delete') {
    if (n) {
      graph.nodes = graph.nodes.filter((x) => x.id !== n.id);
      graph.edges = graph.edges.filter((x) => x.from !== n.id && x.to !== n.id);
      updateSelects();
      updateUI();
      syncGraph();
    } else if (edge) {
      graph.edges = graph.edges.filter((x) => x.id !== edge.id);
      updateUI();
      syncGraph();
    }
  }
};

canvas.onmousemove = (e) => {
  mouse = pos(e);
  cursorVisible = true;
  if (dragNode) {
    dragNode.x = Math.max(R + 4, Math.min(canvas.width - R - 4, mouse.x));
    dragNode.y = Math.max(R + 4, Math.min(canvas.height - R - 4, mouse.y));
    dragMoved = true;
    draw();
  } else if (edgeFrom) {
    draw();
  }
};

canvas.onmouseleave = hideCursor;
window.onblur = hideCursor;

window.onmouseup = (e) => {
  if (!dragNode) return;
  if (!dragMoved) {
    if (e.shiftKey) endId = endId === dragNode.id ? '' : dragNode.id;
    else startId = dragNode.id;
    updateSelects();
    draw();
  } else {
    syncGraph();
  }
  dragNode = null;
};

function resize() {
  canvas.width = Math.max(100, canvas.parentElement.clientWidth);
  canvas.height = Math.max(100, canvas.parentElement.clientHeight);
  draw();
}

window.onresize = resize;
updateSelects();
resize();
updateUI();
pingParticipant();
updateParticipants();
pollSharedBoard();
setInterval(pingParticipant, 2000);
setInterval(updateParticipants, 1500);
setInterval(pollSharedBoard, 500);
setInterval(sendCursor, 150);
setInterval(pollCursors, 200);
window.addEventListener('pagehide', () => {
  navigator.sendBeacon('/api/participants', new Blob([JSON.stringify({ id: userId, name: userName, leave: true })], { type: 'application/json' }));
  hideCursor();
});
