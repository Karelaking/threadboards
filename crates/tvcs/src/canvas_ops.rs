//! Fast read-only Excalidraw (`.excalidraw.md`) summary, bounds & link extraction.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CanvasBounds {
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CanvasSummary {
    pub total_elements: usize,
    pub active_elements: usize,
    pub deleted_elements: usize,
    pub invalid_entries: usize,
    pub text_snippets: Vec<String>,
    pub linked_targets: Vec<String>,
    pub bounds: Option<CanvasBounds>,
}

fn extract_excalidraw_json(raw: &str) -> Option<&str> {
    for fence in ["```json", "```excalidraw-json", "```excalidraw"] {
        if let Some(start) = raw.find(fence) {
            let after_fence = &raw[start + fence.len()..];
            if let Some(nl) = after_fence.find('\n') {
                let body = &after_fence[nl + 1..];
                if let Some(end) = body.find("```") {
                    return Some(body[..end].trim());
                }
            }
        }
    }
    let trimmed = raw.trim();
    if trimmed.starts_with('{') {
        Some(trimmed)
    } else {
        None
    }
}

fn extract_wiki_targets(text: &str, out: &mut BTreeSet<String>) {
    let mut rest = text;
    while let Some(open) = rest.find("[[") {
        let after = &rest[open + 2..];
        let Some(close) = after.find("]]") else {
            break;
        };
        let inner = &after[..close];
        let target = inner
            .split('|')
            .next()
            .unwrap_or("")
            .split('#')
            .next()
            .unwrap_or("")
            .trim();
        if !target.is_empty() {
            out.insert(target.to_string());
        }
        rest = &after[close + 2..];
    }
}

/// Parses an `.excalidraw.md` document or raw Excalidraw JSON safely without mutating it.
pub fn extract_canvas_summary(raw: &str) -> CanvasSummary {
    let Some(json_str) = extract_excalidraw_json(raw) else {
        return CanvasSummary {
            total_elements: 0,
            active_elements: 0,
            deleted_elements: 0,
            invalid_entries: 0,
            text_snippets: Vec::new(),
            linked_targets: Vec::new(),
            bounds: None,
        };
    };

    let Ok(parsed) = serde_json::from_str::<Value>(json_str) else {
        return CanvasSummary {
            total_elements: 0,
            active_elements: 0,
            deleted_elements: 0,
            invalid_entries: 1,
            text_snippets: Vec::new(),
            linked_targets: Vec::new(),
            bounds: None,
        };
    };

    let elements = parsed
        .get("elements")
        .and_then(|v| v.as_array())
        .map(|v| v.as_slice())
        .unwrap_or(&[]);

    let mut active = 0usize;
    let mut deleted = 0usize;
    let mut invalid = 0usize;
    let mut texts: Vec<String> = Vec::new();
    let mut links = BTreeSet::new();
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;

    for el in elements {
        let Some(obj) = el.as_object() else {
            invalid += 1;
            continue;
        };
        if obj.get("isDeleted").and_then(|v| v.as_bool()) == Some(true) {
            deleted += 1;
            continue;
        }
        active += 1;

        if let (Some(x), Some(y)) = (
            obj.get("x").and_then(|v| v.as_f64()),
            obj.get("y").and_then(|v| v.as_f64()),
        ) {
            if x.is_finite() && y.is_finite() {
                let w = obj.get("width").and_then(|v| v.as_f64()).unwrap_or(0.0).max(0.0);
                let h = obj.get("height").and_then(|v| v.as_f64()).unwrap_or(0.0).max(0.0);
                min_x = min_x.min(x);
                min_y = min_y.min(y);
                max_x = max_x.max(x + w);
                max_y = max_y.max(y + h);
            }
        }

        if let Some(text) = obj.get("text").and_then(|v| v.as_str()) {
            let trimmed = text.trim();
            if !trimmed.is_empty() {
                if texts.len() < 200 {
                    texts.push(trimmed.to_string());
                }
                extract_wiki_targets(trimmed, &mut links);
            }
        }

        if let Some(link) = obj.get("link").and_then(|v| v.as_str()) {
            let trimmed = link.trim();
            if !trimmed.is_empty() {
                extract_wiki_targets(trimmed, &mut links);
                if !trimmed.contains("://") && !trimmed.contains("[[") {
                    links.insert(trimmed.to_string());
                }
            }
        }
    }

    let bounds = if min_x.is_finite() && min_y.is_finite() && max_x.is_finite() && max_y.is_finite()
    {
        Some(CanvasBounds {
            min_x,
            min_y,
            max_x,
            max_y,
            width: (max_x - min_x).max(0.0),
            height: (max_y - min_y).max(0.0),
        })
    } else {
        None
    };

    CanvasSummary {
        total_elements: elements.len(),
        active_elements: active,
        deleted_elements: deleted,
        invalid_entries: invalid,
        text_snippets: texts,
        linked_targets: links.into_iter().collect(),
        bounds,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_canvas_summary_bounds_and_links() {
        let md = "# Drawing\n```json\n{\"elements\":[{\"x\":10,\"y\":20,\"width\":100,\"height\":50,\"text\":\"See [[Roadmap|Q4]]\"},{\"x\":0,\"y\":0,\"isDeleted\":true},\"bad\"]}\n```\n";
        let sum = extract_canvas_summary(md);
        assert_eq!(sum.total_elements, 3);
        assert_eq!(sum.active_elements, 1);
        assert_eq!(sum.deleted_elements, 1);
        assert_eq!(sum.invalid_entries, 1);
        assert_eq!(sum.linked_targets, vec!["Roadmap"]);
        let b = sum.bounds.expect("bounds");
        assert_eq!(b.width, 100.0);
        assert_eq!(b.height, 50.0);
    }
}
