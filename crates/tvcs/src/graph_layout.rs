//! Pure-Rust Barnes-Hut quadtree N-body force layout (`O(N log N)`).
//!
//! Pre-settles knowledge graphs off the JS main thread using deterministic
//! golden-angle seeding and `rayon` parallel force evaluation.

use std::collections::HashMap;
use std::f64::consts::PI;

use rayon::prelude::*;
use serde::{Deserialize, Serialize};

const GOLDEN_ANGLE: f64 = 2.399963229728653;
const THETA: f64 = 0.75;
const MAX_QUAD_DEPTH: u8 = 24;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LayoutNodeInput {
    pub id: String,
    #[serde(default)]
    pub x: Option<f64>,
    #[serde(default)]
    pub y: Option<f64>,
    #[serde(default = "default_mass")]
    pub mass: f64,
}

fn default_mass() -> f64 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LayoutLinkInput {
    pub source: String,
    pub target: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GraphLayoutRequest {
    pub nodes: Vec<LayoutNodeInput>,
    #[serde(default)]
    pub links: Vec<LayoutLinkInput>,
    #[serde(default = "default_iterations")]
    pub iterations: usize,
    #[serde(default = "default_charge")]
    pub charge_strength: f64,
    #[serde(default = "default_link_dist")]
    pub link_distance: f64,
    #[serde(default = "default_gravity")]
    pub gravity: f64,
}

fn default_iterations() -> usize {
    120
}
fn default_charge() -> f64 {
    140.0
}
fn default_link_dist() -> f64 {
    68.0
}
fn default_gravity() -> f64 {
    0.04
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LayoutNodePosition {
    pub id: String,
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GraphLayoutResponse {
    pub positions: Vec<LayoutNodePosition>,
    pub iterations: usize,
}

#[derive(Clone)]
struct QuadNode {
    cx: f64,
    cy: f64,
    half: f64,
    mass: f64,
    com_x: f64,
    com_y: f64,
    body_idx: Option<usize>,
    children: Option<[usize; 4]>,
}

impl QuadNode {
    fn new(cx: f64, cy: f64, half: f64) -> Self {
        Self {
            cx,
            cy,
            half,
            mass: 0.0,
            com_x: 0.0,
            com_y: 0.0,
            body_idx: None,
            children: None,
        }
    }

    fn quadrant(&self, x: f64, y: f64) -> usize {
        let east = usize::from(x >= self.cx);
        let south = usize::from(y >= self.cy);
        (south << 1) | east
    }
}

fn insert_body(
    arena: &mut Vec<QuadNode>,
    node_idx: usize,
    body_idx: usize,
    xs: &[f64],
    ys: &[f64],
    masses: &[f64],
    depth: u8,
) {
    let bx = xs[body_idx];
    let by = ys[body_idx];
    let bm = masses[body_idx];

    let total_mass = arena[node_idx].mass + bm;
    if total_mass > 0.0 {
        arena[node_idx].com_x =
            (arena[node_idx].com_x * arena[node_idx].mass + bx * bm) / total_mass;
        arena[node_idx].com_y =
            (arena[node_idx].com_y * arena[node_idx].mass + by * bm) / total_mass;
        arena[node_idx].mass = total_mass;
    }

    if depth >= MAX_QUAD_DEPTH {
        return;
    }

    if arena[node_idx].children.is_none() {
        match arena[node_idx].body_idx {
            None => {
                arena[node_idx].body_idx = Some(body_idx);
                return;
            }
            Some(existing) => {
                arena[node_idx].body_idx = None;
                let half = arena[node_idx].half * 0.5;
                if half <= 1e-6 {
                    return;
                }
                let cx = arena[node_idx].cx;
                let cy = arena[node_idx].cy;
                let base = arena.len();
                arena.push(QuadNode::new(cx - half, cy - half, half));
                arena.push(QuadNode::new(cx + half, cy - half, half));
                arena.push(QuadNode::new(cx - half, cy + half, half));
                arena.push(QuadNode::new(cx + half, cy + half, half));
                let kids = [base, base + 1, base + 2, base + 3];
                arena[node_idx].children = Some(kids);

                let q_old = arena[node_idx].quadrant(xs[existing], ys[existing]);
                insert_body(arena, kids[q_old], existing, xs, ys, masses, depth + 1);
                let q_new = arena[node_idx].quadrant(bx, by);
                insert_body(arena, kids[q_new], body_idx, xs, ys, masses, depth + 1);
                return;
            }
        }
    }

    if let Some(kids) = arena[node_idx].children {
        let q = arena[node_idx].quadrant(bx, by);
        insert_body(arena, kids[q], body_idx, xs, ys, masses, depth + 1);
    }
}

fn accumulate_repulsion(
    arena: &[QuadNode],
    node_idx: usize,
    self_idx: usize,
    x: f64,
    y: f64,
    charge: f64,
    fx: &mut f64,
    fy: &mut f64,
) {
    let q = &arena[node_idx];
    if q.mass <= 0.0 || q.body_idx == Some(self_idx) {
        return;
    }

    let dx = x - q.com_x;
    let dy = y - q.com_y;
    let dist_sq = dx * dx + dy * dy + 16.0;
    let width = q.half * 2.0;

    if q.children.is_none() || (width * width) < (THETA * THETA * dist_sq) {
        let inv_dist = 1.0 / dist_sq.sqrt();
        let force = (charge * q.mass) / dist_sq;
        *fx += dx * inv_dist * force;
        *fy += dy * inv_dist * force;
        return;
    }

    if let Some(kids) = q.children {
        for kid in kids {
            accumulate_repulsion(arena, kid, self_idx, x, y, charge, fx, fy);
        }
    }
}

/// Computes a settled 2D force-directed graph layout using Barnes-Hut + `rayon`.
pub fn compute_barnes_hut_layout(req: &GraphLayoutRequest) -> GraphLayoutResponse {
    let n = req.nodes.len();
    if n == 0 {
        return GraphLayoutResponse {
            positions: Vec::new(),
            iterations: 0,
        };
    }

    let mut id_to_idx: HashMap<&str, usize> = HashMap::with_capacity(n);
    let mut xs = Vec::with_capacity(n);
    let mut ys = Vec::with_capacity(n);
    let mut vxs = vec![0.0f64; n];
    let mut vys = vec![0.0f64; n];
    let mut masses = Vec::with_capacity(n);

    for (i, node) in req.nodes.iter().enumerate() {
        id_to_idx.insert(node.id.as_str(), i);
        let radius = 18.0 * ((i + 1) as f64).sqrt();
        let angle = ((i as f64) * GOLDEN_ANGLE) % (2.0 * PI);
        let x = node
            .x
            .filter(|v| v.is_finite())
            .unwrap_or_else(|| angle.cos() * radius);
        let y = node
            .y
            .filter(|v| v.is_finite())
            .unwrap_or_else(|| angle.sin() * radius);
        xs.push(x);
        ys.push(y);
        masses.push(node.mass.max(0.25).min(20.0));
    }

    let edges: Vec<(usize, usize)> = req
        .links
        .iter()
        .filter_map(|e| {
            let s = *id_to_idx.get(e.source.as_str())?;
            let t = *id_to_idx.get(e.target.as_str())?;
            (s != t).then_some((s, t))
        })
        .collect();

    let iterations = req.iterations.clamp(1, 500);
    let charge = req.charge_strength.max(10.0).min(2000.0);
    let link_dist = req.link_distance.max(10.0).min(400.0);
    let gravity = req.gravity.clamp(0.0, 0.5);
    let damping = 0.84;

    for iter in 0..iterations {
        let alpha = (1.0 - (iter as f64) / (iterations as f64)).max(0.08);

        let mut min_x = f64::INFINITY;
        let mut max_x = f64::NEG_INFINITY;
        let mut min_y = f64::INFINITY;
        let mut max_y = f64::NEG_INFINITY;
        for i in 0..n {
            min_x = min_x.min(xs[i]);
            max_x = max_x.max(xs[i]);
            min_y = min_y.min(ys[i]);
            max_y = max_y.max(ys[i]);
        }
        let cx = (min_x + max_x) * 0.5;
        let cy = (min_y + max_y) * 0.5;
        let half = ((max_x - min_x).max(max_y - min_y) * 0.5 + 16.0).max(16.0);

        let mut arena = Vec::with_capacity(n * 2);
        arena.push(QuadNode::new(cx, cy, half));
        for i in 0..n {
            insert_body(&mut arena, 0, i, &xs, &ys, &masses, 0);
        }

        let mut forces: Vec<(f64, f64)> = (0..n)
            .into_par_iter()
            .map(|i| {
                let mut fx = -xs[i] * gravity;
                let mut fy = -ys[i] * gravity;
                accumulate_repulsion(&arena, 0, i, xs[i], ys[i], charge, &mut fx, &mut fy);
                (fx, fy)
            })
            .collect();

        // Spring attraction along edges
        for &(s, t) in &edges {
            let dx = xs[t] - xs[s];
            let dy = ys[t] - ys[s];
            let dist = (dx * dx + dy * dy).sqrt().max(1.0);
            let pull = (dist - link_dist) * 0.08;
            let fx = (dx / dist) * pull;
            let fy = (dy / dist) * pull;
            forces[s].0 += fx;
            forces[s].1 += fy;
            forces[t].0 -= fx;
            forces[t].1 -= fy;
        }

        for i in 0..n {
            vxs[i] = (vxs[i] + forces[i].0 * alpha) * damping;
            vys[i] = (vys[i] + forces[i].1 * alpha) * damping;
            if vxs[i].is_finite() {
                xs[i] += vxs[i].clamp(-40.0, 40.0);
            }
            if vys[i].is_finite() {
                ys[i] += vys[i].clamp(-40.0, 40.0);
            }
        }
    }

    let positions = req
        .nodes
        .iter()
        .enumerate()
        .map(|(i, node)| LayoutNodePosition {
            id: node.id.clone(),
            x: if xs[i].is_finite() { xs[i] } else { 0.0 },
            y: if ys[i].is_finite() { ys[i] } else { 0.0 },
        })
        .collect();

    GraphLayoutResponse {
        positions,
        iterations,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn barnes_hut_produces_finite_separated_coordinates() {
        let nodes: Vec<LayoutNodeInput> = (0..40)
            .map(|i| LayoutNodeInput {
                id: format!("n{i}"),
                x: None,
                y: None,
                mass: 1.0,
            })
            .collect();
        let links: Vec<LayoutLinkInput> = (0..39)
            .map(|i| LayoutLinkInput {
                source: format!("n{i}"),
                target: format!("n{}", i + 1),
            })
            .collect();

        let res = compute_barnes_hut_layout(&GraphLayoutRequest {
            nodes,
            links,
            iterations: 60,
            charge_strength: 120.0,
            link_distance: 60.0,
            gravity: 0.05,
        });
        assert_eq!(res.positions.len(), 40);
        assert!(res
            .positions
            .iter()
            .all(|p| p.x.is_finite() && p.y.is_finite()));
        let dx = res.positions[0].x - res.positions[39].x;
        let dy = res.positions[0].y - res.positions[39].y;
        assert!((dx * dx + dy * dy).sqrt() > 5.0);
    }
}
