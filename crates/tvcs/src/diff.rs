use std::collections::HashMap;

use serde::{Deserialize, Serialize};

const MYERS_MAX_COMBINED_LINES: usize = 2000;
const MYERS_MAX_EDIT_DISTANCE: usize = 600;
const MAX_WORD_TOKENS: usize = 300;
const HUNK_CONTEXT: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DiffLineKind {
    Equal,
    Add,
    Remove,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiffWordSegment {
    pub kind: DiffLineKind,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiffLine {
    pub kind: DiffLineKind,
    pub text: String,
    pub old_line: Option<usize>,
    pub new_line: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub word_segments: Option<Vec<DiffWordSegment>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiffHunk {
    pub header: String,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TextDiffResult {
    pub hunks: Vec<DiffHunk>,
    pub additions: usize,
    pub deletions: usize,
    pub truncated: bool,
}

#[derive(Clone, Copy)]
enum RawOp {
    Equal,
    Delete,
    Insert,
}

fn backtrack_myers(trace: &[Vec<i32>], n: usize, m: usize) -> Vec<RawOp> {
    let mut ops = Vec::with_capacity(n + m);
    let mut x = n as isize;
    let mut y = m as isize;

    for (d, v) in trace.iter().enumerate().rev() {
        let di = d as isize;
        let k = x - y;
        let read_v = |diag: isize| v[(diag + di) as usize] as isize;
        let prev_k = if k == -di || (k != di && read_v(k - 1) < read_v(k + 1)) {
            k + 1
        } else {
            k - 1
        };
        let prev_x = if d == 0 { 0 } else { read_v(prev_k) };
        let prev_y = prev_x - prev_k;

        while x > prev_x && y > prev_y {
            ops.push(RawOp::Equal);
            x -= 1;
            y -= 1;
        }
        if d > 0 {
            if x == prev_x {
                ops.push(RawOp::Insert);
                y -= 1;
            } else {
                ops.push(RawOp::Delete);
                x -= 1;
            }
        }
    }

    ops.reverse();
    ops
}

fn myers_diff(a: &[&str], b: &[&str], max_edits: usize) -> Option<Vec<RawOp>> {
    let n = a.len();
    let m = b.len();
    if n == 0 {
        return Some(vec![RawOp::Insert; m]);
    }
    if m == 0 {
        return Some(vec![RawOp::Delete; n]);
    }

    let limit = (n + m).min(max_edits);
    let offset = (limit + 1) as isize;
    let mut v = vec![0i32; 2 * limit + 3];
    let mut trace: Vec<Vec<i32>> = Vec::with_capacity(limit + 1);

    for d in 0..=limit {
        let di = d as isize;
        let lo = (offset - di) as usize;
        let hi = (offset + di + 1) as usize;
        trace.push(v[lo..hi].to_vec());

        let mut k = -di;
        while k <= di {
            let ki = (offset + k) as usize;
            let mut x = if k == -di || (k != di && v[ki - 1] < v[ki + 1]) {
                v[ki + 1] as isize
            } else {
                (v[ki - 1] + 1) as isize
            };
            let mut y = x - k;
            while x < n as isize && y < m as isize && a[x as usize] == b[y as usize] {
                x += 1;
                y += 1;
            }
            v[ki] = x as i32;
            if x >= n as isize && y >= m as isize {
                return Some(backtrack_myers(&trace, n, m));
            }
            k += 2;
        }
    }
    None
}

fn find_unique_anchors(
    a: &[&str],
    a0: usize,
    a1: usize,
    b: &[&str],
    b0: usize,
    b1: usize,
) -> Vec<(usize, usize)> {
    let mut counts_a: HashMap<&str, Option<usize>> = HashMap::new();
    for (i, &line) in a.iter().enumerate().take(a1).skip(a0) {
        counts_a
            .entry(line)
            .and_modify(|slot| *slot = None)
            .or_insert(Some(i));
    }

    let mut counts_b: HashMap<&str, Option<usize>> = HashMap::new();
    for (j, &line) in b.iter().enumerate().take(b1).skip(b0) {
        counts_b
            .entry(line)
            .and_modify(|slot| *slot = None)
            .or_insert(Some(j));
    }

    let mut matches: Vec<(usize, usize)> = Vec::new();
    for (i, &line) in a.iter().enumerate().take(a1).skip(a0) {
        if let (Some(Some(pos_a)), Some(Some(pos_b))) = (counts_a.get(line), counts_b.get(line)) {
            matches.push((*pos_a, *pos_b));
        }
    }
    if matches.len() <= 1 {
        return matches;
    }

    let mut tails: Vec<usize> = Vec::new();
    let mut prev_idx: Vec<Option<usize>> = vec![None; matches.len()];

    for (i, &(_, val)) in matches.iter().enumerate() {
        let mut lo = 0;
        let mut hi = tails.len();
        while lo < hi {
            let mid = (lo + hi) / 2;
            if matches[tails[mid]].1 < val {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        if lo > 0 {
            prev_idx[i] = Some(tails[lo - 1]);
        }
        if lo == tails.len() {
            tails.push(i);
        } else {
            tails[lo] = i;
        }
    }

    let mut lis = Vec::with_capacity(tails.len());
    let mut curr = tails.last().copied();
    while let Some(idx) = curr {
        lis.push(matches[idx]);
        curr = prev_idx[idx];
    }
    lis.reverse();
    lis
}

fn diff_slice_into(a: &[&str], b: &[&str], out: &mut Vec<RawOp>) {
    let mut stack: Vec<(usize, usize, usize, usize)> = vec![(0, a.len(), 0, b.len())];

    while let Some((mut a0, mut a1, mut b0, mut b1)) = stack.pop() {
        while a0 < a1 && b0 < b1 && a[a0] == b[b0] {
            out.push(RawOp::Equal);
            a0 += 1;
            b0 += 1;
        }

        let mut suffix_count = 0usize;
        while a1 > a0 && b1 > b0 && a[a1 - 1] == b[b1 - 1] {
            suffix_count += 1;
            a1 -= 1;
            b1 -= 1;
        }

        if a0 == a1 {
            out.extend(std::iter::repeat(RawOp::Insert).take(b1 - b0));
            out.extend(std::iter::repeat(RawOp::Equal).take(suffix_count));
            continue;
        }
        if b0 == b1 {
            out.extend(std::iter::repeat(RawOp::Delete).take(a1 - a0));
            out.extend(std::iter::repeat(RawOp::Equal).take(suffix_count));
            continue;
        }

        let n = a1 - a0;
        let m = b1 - b0;
        if n + m <= MYERS_MAX_COMBINED_LINES {
            if let Some(ops) = myers_diff(&a[a0..a1], &b[b0..b1], MYERS_MAX_EDIT_DISTANCE) {
                out.extend(ops);
                out.extend(std::iter::repeat(RawOp::Equal).take(suffix_count));
                continue;
            }
        }

        let anchors = find_unique_anchors(a, a0, a1, b, b0, b1);
        if !anchors.is_empty() {
            let mut segments: Vec<(usize, usize, usize, usize)> = Vec::new();
            let mut cur_a = a0;
            let mut cur_b = b0;
            for (anc_a, anc_b) in anchors {
                if cur_a < anc_a || cur_b < anc_b {
                    segments.push((cur_a, anc_a, cur_b, anc_b));
                }
                segments.push((anc_a, anc_a + 1, anc_b, anc_b + 1));
                cur_a = anc_a + 1;
                cur_b = anc_b + 1;
            }
            if cur_a < a1 || cur_b < b1 {
                segments.push((cur_a, a1, cur_b, b1));
            }
            if suffix_count > 0 {
                segments.push((a1, a1 + suffix_count, b1, b1 + suffix_count));
            }
            for seg in segments.into_iter().rev() {
                stack.push(seg);
            }
            continue;
        }

        out.extend(std::iter::repeat(RawOp::Delete).take(n));
        out.extend(std::iter::repeat(RawOp::Insert).take(m));
        out.extend(std::iter::repeat(RawOp::Equal).take(suffix_count));
    }
}

fn format_range(start: usize, count: usize) -> String {
    if count == 1 {
        start.to_string()
    } else {
        format!("{start},{count}")
    }
}

fn tokenize_line(line: &str) -> Vec<&str> {
    let mut tokens: Vec<&str> = Vec::new();
    let bytes = line.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        let ch = line[i..].chars().next().unwrap();
        let ch_len = ch.len_utf8();
        if ch.is_whitespace() {
            let start = i;
            i += ch_len;
            while i < bytes.len() {
                let next = line[i..].chars().next().unwrap();
                if !next.is_whitespace() {
                    break;
                }
                i += next.len_utf8();
            }
            tokens.push(&line[start..i]);
        } else if ch.is_ascii_alphanumeric() || ch == '_' {
            let start = i;
            i += ch_len;
            while i < bytes.len() {
                let next = line[i..].chars().next().unwrap();
                if !(next.is_ascii_alphanumeric() || next == '_') {
                    break;
                }
                i += next.len_utf8();
            }
            tokens.push(&line[start..i]);
        } else {
            tokens.push(&line[i..i + ch_len]);
            i += ch_len;
        }
    }
    tokens
}

fn push_word_segment(segments: &mut Vec<DiffWordSegment>, kind: DiffLineKind, text: &str) {
    if let Some(last) = segments.last_mut() {
        if last.kind == kind {
            last.text.push_str(text);
            return;
        }
    }
    segments.push(DiffWordSegment {
        kind,
        text: text.to_string(),
    });
}

fn compute_word_segments(
    before: &str,
    after: &str,
    wanted: DiffLineKind,
) -> Option<Vec<DiffWordSegment>> {
    let a = tokenize_line(before);
    let b = tokenize_line(after);
    if a.len() > MAX_WORD_TOKENS || b.len() > MAX_WORD_TOKENS || before == after {
        return None;
    }

    let n = a.len();
    let m = b.len();
    let stride = m + 1;
    let mut table = vec![0u16; (n + 1) * stride];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            table[i * stride + j] = if a[i] == b[j] {
                table[(i + 1) * stride + (j + 1)] + 1
            } else {
                table[(i + 1) * stride + j].max(table[i * stride + (j + 1)])
            };
        }
    }

    let mut segments: Vec<DiffWordSegment> = Vec::new();
    let mut i = 0usize;
    let mut j = 0usize;
    while i < n && j < m {
        if a[i] == b[j] {
            push_word_segment(&mut segments, DiffLineKind::Equal, b[j]);
            i += 1;
            j += 1;
        } else if table[(i + 1) * stride + j] >= table[i * stride + (j + 1)] {
            if wanted == DiffLineKind::Remove {
                push_word_segment(&mut segments, DiffLineKind::Remove, a[i]);
            }
            i += 1;
        } else {
            if wanted == DiffLineKind::Add {
                push_word_segment(&mut segments, DiffLineKind::Add, b[j]);
            }
            j += 1;
        }
    }
    while i < n {
        if wanted == DiffLineKind::Remove {
            push_word_segment(&mut segments, DiffLineKind::Remove, a[i]);
        }
        i += 1;
    }
    while j < m {
        if wanted == DiffLineKind::Add {
            push_word_segment(&mut segments, DiffLineKind::Add, b[j]);
        }
        j += 1;
    }

    if segments.is_empty() {
        None
    } else {
        Some(segments)
    }
}

fn attach_word_segments(lines: &mut [DiffLine]) {
    let mut i = 0usize;
    while i < lines.len() {
        if lines[i].kind != DiffLineKind::Remove {
            i += 1;
            continue;
        }
        let del_start = i;
        while i < lines.len() && lines[i].kind == DiffLineKind::Remove {
            i += 1;
        }
        let del_end = i;
        let add_start = i;
        while i < lines.len() && lines[i].kind == DiffLineKind::Add {
            i += 1;
        }
        let add_end = i;
        if add_end == add_start {
            continue;
        }

        let pairs = (del_end - del_start).min(add_end - add_start);
        for p in 0..pairs {
            let rem_text = lines[del_start + p].text.clone();
            let add_text = lines[add_start + p].text.clone();
            lines[del_start + p].word_segments =
                compute_word_segments(&rem_text, &add_text, DiffLineKind::Remove);
            lines[add_start + p].word_segments =
                compute_word_segments(&rem_text, &add_text, DiffLineKind::Add);
        }
    }
}

/// Computes a full, non-truncated unified diff between two UTF-8 texts.
pub fn compute_text_diff(before: &str, after: &str) -> TextDiffResult {
    let norm_before = before.replace("\r\n", "\n");
    let norm_after = after.replace("\r\n", "\n");
    let a: Vec<&str> = norm_before.split('\n').collect();
    let b: Vec<&str> = norm_after.split('\n').collect();

    let mut ops = Vec::with_capacity(a.len() + b.len());
    diff_slice_into(&a, &b, &mut ops);

    let mut lines = Vec::with_capacity(ops.len());
    let mut old_line = 1usize;
    let mut new_line = 1usize;
    let mut additions = 0usize;
    let mut deletions = 0usize;
    let mut ia = 0usize;
    let mut ib = 0usize;

    for op in ops {
        match op {
            RawOp::Equal => {
                lines.push(DiffLine {
                    kind: DiffLineKind::Equal,
                    text: a.get(ia).copied().unwrap_or("").to_string(),
                    old_line: Some(old_line),
                    new_line: Some(new_line),
                    word_segments: None,
                });
                old_line += 1;
                new_line += 1;
                ia += 1;
                ib += 1;
            }
            RawOp::Delete => {
                lines.push(DiffLine {
                    kind: DiffLineKind::Remove,
                    text: a.get(ia).copied().unwrap_or("").to_string(),
                    old_line: Some(old_line),
                    new_line: None,
                    word_segments: None,
                });
                old_line += 1;
                deletions += 1;
                ia += 1;
            }
            RawOp::Insert => {
                lines.push(DiffLine {
                    kind: DiffLineKind::Add,
                    text: b.get(ib).copied().unwrap_or("").to_string(),
                    old_line: None,
                    new_line: Some(new_line),
                    word_segments: None,
                });
                new_line += 1;
                additions += 1;
                ib += 1;
            }
        }
    }

    attach_word_segments(&mut lines);

    let change_indices: Vec<usize> = lines
        .iter()
        .enumerate()
        .filter_map(|(idx, line)| (line.kind != DiffLineKind::Equal).then_some(idx))
        .collect();

    let mut ranges: Vec<(usize, usize)> = Vec::new();
    for idx in change_indices {
        let start = idx.saturating_sub(HUNK_CONTEXT);
        let end = (idx + HUNK_CONTEXT).min(lines.len().saturating_sub(1));
        if let Some(last) = ranges.last_mut() {
            if start <= last.1 + 1 {
                last.1 = last.1.max(end);
                continue;
            }
        }
        ranges.push((start, end));
    }

    let hunks = ranges
        .into_iter()
        .map(|(start, end)| {
            let hunk_lines = lines[start..=end].to_vec();
            let old_start = hunk_lines.iter().find_map(|l| l.old_line).unwrap_or(0);
            let new_start = hunk_lines.iter().find_map(|l| l.new_line).unwrap_or(0);
            let old_count = hunk_lines.iter().filter(|l| l.old_line.is_some()).count();
            let new_count = hunk_lines.iter().filter(|l| l.new_line.is_some()).count();
            let header = format!(
                "@@ -{} +{} @@",
                format_range(old_start, old_count),
                format_range(new_start, new_count)
            );
            DiffHunk {
                header,
                lines: hunk_lines,
            }
        })
        .collect();

    TextDiffResult {
        hunks,
        additions,
        deletions,
        truncated: false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn word_segments_highlight_modified_tokens() {
        let res = compute_text_diff(
            "Launch the beta product on Monday",
            "Launch the final product on Friday",
        );
        assert_eq!(res.hunks.len(), 1);
        let lines = &res.hunks[0].lines;
        let rem = lines.iter().find(|l| l.kind == DiffLineKind::Remove).unwrap();
        let add = lines.iter().find(|l| l.kind == DiffLineKind::Add).unwrap();
        let rem_segs = rem.word_segments.as_ref().expect("removed word segments");
        let add_segs = add.word_segments.as_ref().expect("added word segments");
        assert!(rem_segs
            .iter()
            .any(|s| s.kind == DiffLineKind::Remove && s.text == "beta"));
        assert!(rem_segs
            .iter()
            .any(|s| s.kind == DiffLineKind::Remove && s.text == "Monday"));
        assert!(add_segs
            .iter()
            .any(|s| s.kind == DiffLineKind::Add && s.text == "final"));
        assert!(add_segs
            .iter()
            .any(|s| s.kind == DiffLineKind::Add && s.text == "Friday"));
        assert_eq!(
            rem_segs.iter().map(|s| s.text.as_str()).collect::<String>(),
            rem.text
        );
        assert_eq!(
            add_segs.iter().map(|s| s.text.as_str()).collect::<String>(),
            add.text
        );
    }
}
