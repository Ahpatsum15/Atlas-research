export interface AnalyticsNode {
  id: string;
  nodeType: string;
  label: string;
  year?: number | null;
}

export interface AnalyticsEdge {
  id: string;
  source: string;
  target: string;
  edgeType: string;
}

export interface GraphMetrics {
  degreeCentrality: Record<string, number>;
  betweennessCentrality: Record<string, number>;
  pageRank: Record<string, number>;
  communities: Record<string, number>;
  connectedComponents: string[][];
}

export function computeDegreeCentrality(
  nodes: AnalyticsNode[],
  edges: AnalyticsEdge[]
): Record<string, number> {
  const n = nodes.length;
  const counts: Record<string, number> = {};
  for (const node of nodes) counts[node.id] = 0;

  for (const e of edges) {
    if (counts[e.source] !== undefined) counts[e.source] += 1;
    if (counts[e.target] !== undefined) counts[e.target] += 1;
  }

  const denom = Math.max(1, n - 1);
  const result: Record<string, number> = {};
  for (const node of nodes) {
    result[node.id] = Number((counts[node.id] / denom).toFixed(4));
  }
  return result;
}

/**
 * Brandes' algorithm for unweighted undirected betweenness centrality.
 */
export function computeBetweennessCentrality(
  nodes: AnalyticsNode[],
  edges: AnalyticsEdge[]
): Record<string, number> {
  const adj = new Map<string, Set<string>>();
  for (const n of nodes) adj.set(n.id, new Set());
  for (const e of edges) {
    if (adj.has(e.source) && adj.has(e.target) && e.source !== e.target) {
      adj.get(e.source)!.add(e.target);
      adj.get(e.target)!.add(e.source);
    }
  }

  const cb: Record<string, number> = {};
  for (const n of nodes) cb[n.id] = 0;

  for (const sNode of nodes) {
    const s = sNode.id;
    const stack: string[] = [];
    const pred = new Map<string, string[]>();
    const sigma = new Map<string, number>();
    const dist = new Map<string, number>();

    for (const v of nodes) {
      pred.set(v.id, []);
      sigma.set(v.id, 0);
      dist.set(v.id, -1);
    }
    sigma.set(s, 1);
    dist.set(s, 0);

    const queue: string[] = [s];
    while (queue.length > 0) {
      const v = queue.shift()!;
      stack.push(v);
      const dv = dist.get(v)!;
      for (const w of adj.get(v) ?? []) {
        if (dist.get(w)! < 0) {
          queue.push(w);
          dist.set(w, dv + 1);
        }
        if (dist.get(w) === dv + 1) {
          sigma.set(w, sigma.get(w)! + sigma.get(v)!);
          pred.get(w)!.push(v);
        }
      }
    }

    const delta = new Map<string, number>();
    for (const v of nodes) delta.set(v.id, 0);

    while (stack.length > 0) {
      const w = stack.pop()!;
      for (const v of pred.get(w)!) {
        const ratio = (sigma.get(v)! / Math.max(1, sigma.get(w)!)) * (1 + delta.get(w)!);
        delta.set(v, delta.get(v)! + ratio);
      }
      if (w !== s) {
        cb[w] += delta.get(w)!;
      }
    }
  }

  const n = nodes.length;
  const norm = n > 2 ? 1 / ((n - 1) * (n - 2)) : 1;
  for (const key of Object.keys(cb)) {
    cb[key] = Number(((cb[key] / 2) * norm).toFixed(4));
  }
  return cb;
}

/**
 * Iterative PageRank over directed edges (with dangling-node handling).
 */
export function computePageRank(
  nodes: AnalyticsNode[],
  edges: AnalyticsEdge[],
  damping = 0.85,
  iterations = 30
): Record<string, number> {
  const n = nodes.length;
  if (n === 0) return {};

  const outLinks = new Map<string, string[]>();
  const inLinks = new Map<string, string[]>();
  for (const node of nodes) {
    outLinks.set(node.id, []);
    inLinks.set(node.id, []);
  }
  for (const e of edges) {
    if (outLinks.has(e.source) && inLinks.has(e.target) && e.source !== e.target) {
      outLinks.get(e.source)!.push(e.target);
      inLinks.get(e.target)!.push(e.source);
    }
  }

  let pr: Record<string, number> = {};
  for (const node of nodes) pr[node.id] = 1 / n;

  for (let iter = 0; iter < iterations; iter++) {
    let danglingSum = 0;
    for (const node of nodes) {
      if ((outLinks.get(node.id)?.length ?? 0) === 0) {
        danglingSum += pr[node.id];
      }
    }
    const next: Record<string, number> = {};
    for (const node of nodes) {
      let sum = 0;
      for (const src of inLinks.get(node.id) ?? []) {
        sum += pr[src] / Math.max(1, outLinks.get(src)!.length);
      }
      next[node.id] = (1 - damping) / n + damping * (sum + danglingSum / n);
    }
    pr = next;
  }

  for (const key of Object.keys(pr)) {
    pr[key] = Number(pr[key].toFixed(4));
  }
  return pr;
}

/**
 * Deterministic label propagation community detection.
 */
export function detectCommunities(
  nodes: AnalyticsNode[],
  edges: AnalyticsEdge[]
): Record<string, number> {
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) {
    if (adj.has(e.source) && adj.has(e.target) && e.source !== e.target) {
      adj.get(e.source)!.push(e.target);
      adj.get(e.target)!.push(e.source);
    }
  }

  const labels = new Map<string, number>();
  nodes.forEach((n, idx) => labels.set(n.id, idx));

  for (let iter = 0; iter < 15; iter++) {
    let changed = false;
    for (const n of nodes) {
      const neighbors = adj.get(n.id) ?? [];
      if (neighbors.length === 0) continue;
      const freq = new Map<number, number>();
      for (const nb of neighbors) {
        const lbl = labels.get(nb)!;
        freq.set(lbl, (freq.get(lbl) ?? 0) + 1);
      }
      let bestLabel = labels.get(n.id)!;
      let bestCount = -1;
      for (const [lbl, count] of freq.entries()) {
        if (count > bestCount || (count === bestCount && lbl < bestLabel)) {
          bestCount = count;
          bestLabel = lbl;
        }
      }
      if (bestLabel !== labels.get(n.id)) {
        labels.set(n.id, bestLabel);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Re-index communities cleanly starting from 0
  const remap = new Map<number, number>();
  const result: Record<string, number> = {};
  let nextIdx = 0;
  for (const n of nodes) {
    const raw = labels.get(n.id)!;
    if (!remap.has(raw)) {
      remap.set(raw, nextIdx++);
    }
    result[n.id] = remap.get(raw)!;
  }
  return result;
}

export function findConnectedComponents(
  nodes: AnalyticsNode[],
  edges: AnalyticsEdge[]
): string[][] {
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) {
    if (adj.has(e.source) && adj.has(e.target)) {
      adj.get(e.source)!.push(e.target);
      adj.get(e.target)!.push(e.source);
    }
  }

  const visited = new Set<string>();
  const components: string[][] = [];

  for (const n of nodes) {
    if (visited.has(n.id)) continue;
    const comp: string[] = [];
    const queue = [n.id];
    visited.add(n.id);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      comp.push(cur);
      for (const nb of adj.get(cur) ?? []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    components.push(comp);
  }
  return components;
}

export function findShortestPath(
  nodes: AnalyticsNode[],
  edges: AnalyticsEdge[],
  startId: string,
  endId: string
): { nodeIds: string[]; edgeIds: string[] } | null {
  if (startId === endId) return { nodeIds: [startId], edgeIds: [] };
  const adj = new Map<string, Array<{ next: string; edgeId: string }>>();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) {
    if (adj.has(e.source) && adj.has(e.target)) {
      adj.get(e.source)!.push({ next: e.target, edgeId: e.id });
      adj.get(e.target)!.push({ next: e.source, edgeId: e.id });
    }
  }

  const visited = new Set<string>([startId]);
  const parent = new Map<string, { prev: string; edgeId: string }>();
  const queue: string[] = [startId];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === endId) {
      const nodeIds: string[] = [endId];
      const edgeIds: string[] = [];
      let walker = endId;
      while (parent.has(walker)) {
        const p = parent.get(walker)!;
        edgeIds.unshift(p.edgeId);
        nodeIds.unshift(p.prev);
        walker = p.prev;
      }
      return { nodeIds, edgeIds };
    }
    for (const step of adj.get(cur) ?? []) {
      if (!visited.has(step.next)) {
        visited.add(step.next);
        parent.set(step.next, { prev: cur, edgeId: step.edgeId });
        queue.push(step.next);
      }
    }
  }
  return null;
}

export function computeAllGraphMetrics(
  nodes: AnalyticsNode[],
  edges: AnalyticsEdge[]
): GraphMetrics {
  return {
    degreeCentrality: computeDegreeCentrality(nodes, edges),
    betweennessCentrality: computeBetweennessCentrality(nodes, edges),
    pageRank: computePageRank(nodes, edges),
    communities: detectCommunities(nodes, edges),
    connectedComponents: findConnectedComponents(nodes, edges),
  };
}

export function computeDeterministicLayout(
  nodes: AnalyticsNode[],
  mode: string
): Record<string, { x: number; y: number }> {
  const positions: Record<string, { x: number; y: number }> = {};
  if (nodes.length === 0) return positions;

  if (mode === 'citation') {
    // Chronological horizontal timeline layout by publication year
    const sorted = [...nodes].sort((a, b) => (a.year ?? 2025) - (b.year ?? 2025));
    const cols = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(sorted.length))));
    sorted.forEach((node, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      positions[node.id] = {
        x: 80 + col * 320 + (row % 2 === 1 ? 60 : 0),
        y: 80 + row * 185,
      };
    });
    return positions;
  }

  // Group by nodeType into radial/layered rings for clean readability
  const groups = new Map<string, AnalyticsNode[]>();
  for (const n of nodes) {
    const arr = groups.get(n.nodeType) ?? [];
    arr.push(n);
    groups.set(n.nodeType, arr);
  }

  const groupKeys = Array.from(groups.keys());
  const centerX = 520;
  const centerY = 360;

  groupKeys.forEach((gKey, gIdx) => {
    const list = groups.get(gKey)!;
    const radius = groupKeys.length === 1 ? 260 : 170 + gIdx * 175;
    list.forEach((node, i) => {
      const angle = (2 * Math.PI * i) / Math.max(1, list.length) - Math.PI / 2 + gIdx * 0.35;
      positions[node.id] = {
        x: Math.round(centerX + radius * Math.cos(angle) * 1.25),
        y: Math.round(centerY + radius * Math.sin(angle) * 0.92),
      };
    });
  });

  return positions;
}
