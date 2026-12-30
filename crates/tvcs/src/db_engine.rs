//! High-performance Rust database query, aggregation, formula, and CSV engine.
//!
//! Offloads heavy `.db.md` operations off the JS main thread:
//! - Recursive AND/OR filtering (exact schema parity with `lib/modus-db.ts`)
//! - Multi-key sorting (numbers, booleans, case-insensitive strings)
//! - Grouping and column summary aggregations (sum/avg/median/min/max/range/etc.)
//! - Paginated view queries for large tables (10k+ rows)
//! - Expression tokenizer, AST parser, and evaluator for formulas (parallelized via `rayon`)
//! - RFC-4180 CSV parser & writer (quoted fields, escaped quotes, CRLF/LF)

use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet};

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const PARALLEL_THRESHOLD: usize = 128;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbRowInput {
    pub id: String,
    #[serde(default)]
    pub values: BTreeMap<String, Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum DbFilterNode {
    Group {
        #[serde(default)]
        id: String,
        group: String,
        #[serde(default)]
        items: Vec<DbFilterNode>,
    },
    Rule {
        #[serde(default)]
        id: String,
        prop: String,
        op: String,
        #[serde(default)]
        value: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbSortRule {
    pub prop: String,
    #[serde(default)]
    pub desc: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbColCalcRequest {
    pub prop: String,
    pub fn_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbQueryRequest {
    pub rows: Vec<DbRowInput>,
    #[serde(default)]
    pub filter: Option<DbFilterNode>,
    #[serde(default)]
    pub sorts: Vec<DbSortRule>,
    #[serde(default)]
    pub search: Option<String>,
    #[serde(default)]
    pub group_by: Option<String>,
    #[serde(default)]
    pub calcs: Vec<DbColCalcRequest>,
    #[serde(default)]
    pub offset: usize,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbGroupBucket {
    pub key: String,
    pub count: usize,
    pub row_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbCalcResult {
    pub prop: String,
    pub fn_name: String,
    pub value: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbQueryResponse {
    pub total_rows: usize,
    pub filtered_rows: usize,
    pub rows: Vec<DbRowInput>,
    pub groups: Vec<DbGroupBucket>,
    pub calcs: Vec<DbCalcResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbFormulaBatchRequest {
    pub expr: String,
    pub rows: Vec<DbRowInput>,
    #[serde(default)]
    pub prop_name_to_id: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbFormulaBatchResponse {
    pub values: HashMap<String, Value>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbCsvParseResult {
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
}

fn value_to_string(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::Bool(b) => {
            if *b {
                "true".to_string()
            } else {
                "false".to_string()
            }
        }
        Value::Number(n) => n.to_string(),
        Value::String(s) => s.clone(),
        Value::Array(arr) => arr
            .iter()
            .map(value_to_string)
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(", "),
        Value::Object(map) => {
            if let Some(s) = map.get("start").or_else(|| map.get("date")).or_else(|| map.get("name")) {
                value_to_string(s)
            } else {
                serde_json::to_string(v).unwrap_or_default()
            }
        }
    }
}

fn value_to_f64(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64().filter(|x| x.is_finite()),
        Value::String(s) => {
            let clean = s.trim().replace([',', '$', '€', '£', '₹', '%'], "");
            if clean.is_empty() {
                None
            } else {
                clean.parse::<f64>().ok().filter(|x| x.is_finite())
            }
        }
        Value::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
        _ => None,
    }
}

fn value_is_truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|x| x != 0.0 && !x.is_nan()).unwrap_or(false),
        Value::String(s) => {
            let low = s.trim().to_lowercase();
            !low.is_empty() && low != "false" && low != "0"
        }
        Value::Array(arr) => !arr.is_empty(),
        Value::Object(map) => !map.is_empty(),
    }
}

fn value_is_empty(v: &Value) -> bool {
    match v {
        Value::Null => true,
        Value::String(s) => s.trim().is_empty(),
        Value::Array(arr) => arr.is_empty(),
        Value::Object(map) => map.is_empty(),
        Value::Bool(_) | Value::Number(_) => false,
    }
}

fn eval_filter_rule(row: &DbRowInput, prop: &str, op: &str, target: &str) -> bool {
    let raw = row.values.get(prop).unwrap_or(&Value::Null);
    let text = value_to_string(raw);
    let text_low = text.trim().to_lowercase();
    let target_low = target.trim().to_lowercase();

    match op.trim().to_lowercase().as_str() {
        "empty" | "is_empty" => value_is_empty(raw),
        "not_empty" | "is_not_empty" => !value_is_empty(raw),
        "checked" | "is_checked" => value_is_truthy(raw),
        "unchecked" | "is_unchecked" => !value_is_truthy(raw),
        "eq" | "is" | "equals" => {
            if let (Some(a), Some(b)) = (value_to_f64(raw), target.trim().parse::<f64>().ok()) {
                (a - b).abs() < f64::EPSILON
            } else {
                text_low == target_low
            }
        }
        "ne" | "is_not" | "not_equals" => {
            if let (Some(a), Some(b)) = (value_to_f64(raw), target.trim().parse::<f64>().ok()) {
                (a - b).abs() >= f64::EPSILON
            } else {
                text_low != target_low
            }
        }
        "contains" => {
            if let Value::Array(arr) = raw {
                arr.iter()
                    .any(|item| value_to_string(item).to_lowercase().contains(&target_low))
            } else {
                text_low.contains(&target_low)
            }
        }
        "not_contains" => !text_low.contains(&target_low),
        "starts_with" => text_low.starts_with(&target_low),
        "ends_with" => text_low.ends_with(&target_low),
        "gt" => match (value_to_f64(raw), target.trim().parse::<f64>().ok()) {
            (Some(a), Some(b)) => a > b,
            _ => text_low > target_low,
        },
        "gte" => match (value_to_f64(raw), target.trim().parse::<f64>().ok()) {
            (Some(a), Some(b)) => a >= b,
            _ => text_low >= target_low,
        },
        "lt" => match (value_to_f64(raw), target.trim().parse::<f64>().ok()) {
            (Some(a), Some(b)) => a < b,
            _ => text_low < target_low,
        },
        "lte" => match (value_to_f64(raw), target.trim().parse::<f64>().ok()) {
            (Some(a), Some(b)) => a <= b,
            _ => text_low <= target_low,
        },
        _ => true,
    }
}

fn eval_filter_node(row: &DbRowInput, node: &DbFilterNode) -> bool {
    match node {
        DbFilterNode::Rule {
            prop, op, value, ..
        } => eval_filter_rule(row, prop, op, value),
        DbFilterNode::Group { group, items, .. } => {
            if items.is_empty() {
                return true;
            }
            if group.eq_ignore_ascii_case("or") {
                items.iter().any(|item| eval_filter_node(row, item))
            } else {
                items.iter().all(|item| eval_filter_node(row, item))
            }
        }
    }
}

fn row_matches_search(row: &DbRowInput, query_lower: &str) -> bool {
    if query_lower.is_empty() {
        return true;
    }
    row.values
        .values()
        .any(|v| value_to_string(v).to_lowercase().contains(query_lower))
}

fn compare_values(a: &Value, b: &Value) -> Ordering {
    let ae = value_is_empty(a);
    let be = value_is_empty(b);
    if ae && be {
        return Ordering::Equal;
    }
    if ae {
        return Ordering::Greater;
    }
    if be {
        return Ordering::Less;
    }
    if let (Some(na), Some(nb)) = (value_to_f64(a), value_to_f64(b)) {
        return na.partial_cmp(&nb).unwrap_or(Ordering::Equal);
    }
    let sa = value_to_string(a).to_lowercase();
    let sb = value_to_string(b).to_lowercase();
    sa.cmp(&sb)
}

fn compute_column_calc(rows: &[&DbRowInput], prop: &str, fn_name: &str) -> Value {
    let total = rows.len();
    let values: Vec<&Value> = rows
        .iter()
        .map(|r| r.values.get(prop).unwrap_or(&Value::Null))
        .collect();

    match fn_name {
        "count_all" | "count" => json!(total),
        "empty" => json!(values.iter().filter(|v| value_is_empty(v)).count()),
        "not_empty" => json!(values.iter().filter(|v| !value_is_empty(v)).count()),
        "count_values" => json!(values.iter().filter(|v| !value_is_empty(v)).count()),
        "unique" => {
            let set: HashSet<String> = values
                .iter()
                .filter(|v| !value_is_empty(v))
                .map(|v| value_to_string(v).trim().to_lowercase())
                .collect();
            json!(set.len())
        }
        "percent_empty" => {
            if total == 0 {
                json!(0)
            } else {
                let c = values.iter().filter(|v| value_is_empty(v)).count();
                json!((c as f64 / total as f64) * 100.0)
            }
        }
        "percent_not_empty" => {
            if total == 0 {
                json!(0)
            } else {
                let c = values.iter().filter(|v| !value_is_empty(v)).count();
                json!((c as f64 / total as f64) * 100.0)
            }
        }
        "checked" => json!(values.iter().filter(|v| value_is_truthy(v)).count()),
        "unchecked" => json!(values.iter().filter(|v| !value_is_truthy(v)).count()),
        "percent_checked" => {
            if total == 0 {
                json!(0)
            } else {
                let c = values.iter().filter(|v| value_is_truthy(v)).count();
                json!((c as f64 / total as f64) * 100.0)
            }
        }
        "percent_unchecked" => {
            if total == 0 {
                json!(0)
            } else {
                let c = values.iter().filter(|v| !value_is_truthy(v)).count();
                json!((c as f64 / total as f64) * 100.0)
            }
        }
        "sum" | "average" | "avg" | "median" | "min" | "max" | "range" => {
            let mut nums: Vec<f64> = values.iter().filter_map(|v| value_to_f64(v)).collect();
            if nums.is_empty() {
                return Value::Null;
            }
            nums.sort_by(|a, b| a.partial_cmp(b).unwrap_or(Ordering::Equal));
            match fn_name {
                "sum" => json!(nums.iter().sum::<f64>()),
                "average" | "avg" => json!(nums.iter().sum::<f64>() / nums.len() as f64),
                "min" => json!(nums[0]),
                "max" => json!(nums[nums.len() - 1]),
                "range" => json!(nums[nums.len() - 1] - nums[0]),
                "median" => {
                    let mid = nums.len() / 2;
                    let med = if nums.len() % 2 == 0 {
                        (nums[mid - 1] + nums[mid]) / 2.0
                    } else {
                        nums[mid]
                    };
                    json!(med)
                }
                _ => Value::Null,
            }
        }
        _ => Value::Null,
    }
}

/// Runs filter + search + multi-sort + grouping + column calcs + pagination off the JS thread.
pub fn db_query_view(req: &DbQueryRequest) -> DbQueryResponse {
    let total_rows = req.rows.len();
    let search_low = req
        .search
        .as_deref()
        .unwrap_or("")
        .trim()
        .to_lowercase();

    let mut matched: Vec<&DbRowInput> = if total_rows >= PARALLEL_THRESHOLD {
        req.rows
            .par_iter()
            .filter(|row| {
                let ok_filter = req
                    .filter
                    .as_ref()
                    .map(|f| eval_filter_node(row, f))
                    .unwrap_or(true);
                ok_filter && row_matches_search(row, &search_low)
            })
            .collect()
    } else {
        req.rows
            .iter()
            .filter(|row| {
                let ok_filter = req
                    .filter
                    .as_ref()
                    .map(|f| eval_filter_node(row, f))
                    .unwrap_or(true);
                ok_filter && row_matches_search(row, &search_low)
            })
            .collect()
    };

    if !req.sorts.is_empty() {
        let sorts = &req.sorts;
        matched.sort_by(|a, b| {
            for rule in sorts {
                let va = a.values.get(&rule.prop).unwrap_or(&Value::Null);
                let vb = b.values.get(&rule.prop).unwrap_or(&Value::Null);
                let ord = compare_values(va, vb);
                if ord != Ordering::Equal {
                    return if rule.desc { ord.reverse() } else { ord };
                }
            }
            Ordering::Equal
        });
    }

    let filtered_rows = matched.len();

    let groups: Vec<DbGroupBucket> = if let Some(ref group_prop) = req.group_by {
        let mut buckets: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for row in &matched {
            let key = row
                .values
                .get(group_prop)
                .map(value_to_string)
                .unwrap_or_default();
            let norm = if key.trim().is_empty() {
                "Uncategorized".to_string()
            } else {
                key
            };
            buckets.entry(norm).or_default().push(row.id.clone());
        }
        buckets
            .into_iter()
            .map(|(key, row_ids)| DbGroupBucket {
                count: row_ids.len(),
                key,
                row_ids,
            })
            .collect()
    } else {
        Vec::new()
    };

    let calcs: Vec<DbCalcResult> = req
        .calcs
        .iter()
        .map(|calc| DbCalcResult {
            prop: calc.prop.clone(),
            fn_name: calc.fn_name.clone(),
            value: compute_column_calc(&matched, &calc.prop, &calc.fn_name),
        })
        .collect();

    let start = req.offset.min(filtered_rows);
    let end = match req.limit {
        Some(lim) => start.saturating_add(lim).min(filtered_rows),
        None => filtered_rows,
    };
    let page_rows = matched[start..end].iter().map(|r| (*r).clone()).collect();

    DbQueryResponse {
        total_rows,
        filtered_rows,
        rows: page_rows,
        groups,
        calcs,
    }
}

// ============================================================================
// Pure-Rust Formula Expression Compiler & Evaluator
// ============================================================================

#[derive(Debug, Clone)]
enum FxTok {
    Num(f64),
    Str(String),
    Id(String),
    Op(String),
}

#[derive(Debug, Clone)]
enum FxExpr {
    Lit(Value),
    Name(String),
    Call(String, Vec<FxExpr>),
    Bin(String, Box<FxExpr>, Box<FxExpr>),
    Neg(Box<FxExpr>),
    Not(Box<FxExpr>),
    Ternary(Box<FxExpr>, Box<FxExpr>, Box<FxExpr>),
}

fn tokenize_formula(input: &str) -> Result<Vec<FxTok>, String> {
    let chars: Vec<char> = input.chars().collect();
    let mut i = 0usize;
    let mut tokens = Vec::new();
    while i < chars.len() {
        let ch = chars[i];
        if ch.is_whitespace() {
            i += 1;
            continue;
        }
        if ch.is_ascii_digit() || (ch == '.' && i + 1 < chars.len() && chars[i + 1].is_ascii_digit()) {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                i += 1;
            }
            let s: String = chars[start..i].iter().collect();
            let n = s
                .parse::<f64>()
                .map_err(|_| format!("Invalid number literal: {s}"))?;
            tokens.push(FxTok::Num(n));
            continue;
        }
        if ch == '"' || ch == '\'' {
            let quote = ch;
            i += 1;
            let mut s = String::new();
            while i < chars.len() && chars[i] != quote {
                if chars[i] == '\\' && i + 1 < chars.len() {
                    i += 1;
                    match chars[i] {
                        'n' => s.push('\n'),
                        't' => s.push('\t'),
                        'r' => s.push('\r'),
                        other => s.push(other),
                    }
                } else {
                    s.push(chars[i]);
                }
                i += 1;
            }
            if i >= chars.len() {
                return Err("Unterminated string literal".to_string());
            }
            i += 1;
            tokens.push(FxTok::Str(s));
            continue;
        }
        if ch.is_ascii_alphabetic() || ch == '_' {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_alphanumeric() || chars[i] == '_') {
                i += 1;
            }
            let id: String = chars[start..i].iter().collect();
            tokens.push(FxTok::Id(id));
            continue;
        }
        let two = if i + 1 < chars.len() {
            format!("{ch}{}", chars[i + 1])
        } else {
            String::new()
        };
        if ["==", "!=", "<=", ">=", "&&", "||"].contains(&two.as_str()) {
            tokens.push(FxTok::Op(two));
            i += 2;
            continue;
        }
        if "+-*/%()?:,!<>=.".contains(ch) {
            tokens.push(FxTok::Op(ch.to_string()));
            i += 1;
            continue;
        }
        return Err(format!("Unexpected character in formula: {ch}"));
    }
    Ok(tokens)
}

struct FxParser {
    tokens: Vec<FxTok>,
    pos: usize,
}

impl FxParser {
    fn peek(&self) -> Option<&FxTok> {
        self.tokens.get(self.pos)
    }

    fn eat_op(&mut self, op: &str) -> bool {
        if matches!(self.peek(), Some(FxTok::Op(s)) if s == op) {
            self.pos += 1;
            true
        } else {
            false
        }
    }

    fn parse_ternary(&mut self) -> Result<FxExpr, String> {
        let cond = self.parse_or()?;
        if self.eat_op("?") {
            let then_expr = self.parse_ternary()?;
            if !self.eat_op(":") {
                return Err("Expected ':' in conditional expression".to_string());
            }
            let else_expr = self.parse_ternary()?;
            Ok(FxExpr::Ternary(
                Box::new(cond),
                Box::new(then_expr),
                Box::new(else_expr),
            ))
        } else {
            Ok(cond)
        }
    }

    fn parse_or(&mut self) -> Result<FxExpr, String> {
        let mut lhs = self.parse_and()?;
        while self.eat_op("||") {
            let rhs = self.parse_and()?;
            lhs = FxExpr::Bin("||".to_string(), Box::new(lhs), Box::new(rhs));
        }
        Ok(lhs)
    }

    fn parse_and(&mut self) -> Result<FxExpr, String> {
        let mut lhs = self.parse_eq()?;
        while self.eat_op("&&") {
            let rhs = self.parse_eq()?;
            lhs = FxExpr::Bin("&&".to_string(), Box::new(lhs), Box::new(rhs));
        }
        Ok(lhs)
    }

    fn parse_eq(&mut self) -> Result<FxExpr, String> {
        let mut lhs = self.parse_cmp()?;
        loop {
            let op = if self.eat_op("==") {
                Some("==")
            } else if self.eat_op("!=") {
                Some("!=")
            } else {
                None
            };
            if let Some(op) = op {
                let rhs = self.parse_cmp()?;
                lhs = FxExpr::Bin(op.to_string(), Box::new(lhs), Box::new(rhs));
            } else {
                break;
            }
        }
        Ok(lhs)
    }

    fn parse_cmp(&mut self) -> Result<FxExpr, String> {
        let mut lhs = self.parse_add()?;
        loop {
            let op = if self.eat_op("<=") {
                Some("<=")
            } else if self.eat_op(">=") {
                Some(">=")
            } else if self.eat_op("<") {
                Some("<")
            } else if self.eat_op(">") {
                Some(">")
            } else {
                None
            };
            if let Some(op) = op {
                let rhs = self.parse_add()?;
                lhs = FxExpr::Bin(op.to_string(), Box::new(lhs), Box::new(rhs));
            } else {
                break;
            }
        }
        Ok(lhs)
    }

    fn parse_add(&mut self) -> Result<FxExpr, String> {
        let mut lhs = self.parse_mul()?;
        loop {
            let op = if self.eat_op("+") {
                Some("+")
            } else if self.eat_op("-") {
                Some("-")
            } else {
                None
            };
            if let Some(op) = op {
                let rhs = self.parse_mul()?;
                lhs = FxExpr::Bin(op.to_string(), Box::new(lhs), Box::new(rhs));
            } else {
                break;
            }
        }
        Ok(lhs)
    }

    fn parse_mul(&mut self) -> Result<FxExpr, String> {
        let mut lhs = self.parse_unary()?;
        loop {
            let op = if self.eat_op("*") {
                Some("*")
            } else if self.eat_op("/") {
                Some("/")
            } else if self.eat_op("%") {
                Some("%")
            } else {
                None
            };
            if let Some(op) = op {
                let rhs = self.parse_unary()?;
                lhs = FxExpr::Bin(op.to_string(), Box::new(lhs), Box::new(rhs));
            } else {
                break;
            }
        }
        Ok(lhs)
    }

    fn parse_unary(&mut self) -> Result<FxExpr, String> {
        if self.eat_op("-") {
            return Ok(FxExpr::Neg(Box::new(self.parse_unary()?)));
        }
        if self.eat_op("!") {
            return Ok(FxExpr::Not(Box::new(self.parse_unary()?)));
        }
        self.parse_primary()
    }

    fn parse_primary(&mut self) -> Result<FxExpr, String> {
        match self.tokens.get(self.pos).cloned() {
            Some(FxTok::Num(n)) => {
                self.pos += 1;
                Ok(FxExpr::Lit(json!(n)))
            }
            Some(FxTok::Str(s)) => {
                self.pos += 1;
                Ok(FxExpr::Lit(Value::String(s)))
            }
            Some(FxTok::Id(name)) => {
                self.pos += 1;
                if self.eat_op("(") {
                    let mut args = Vec::new();
                    if !self.eat_op(")") {
                        loop {
                            args.push(self.parse_ternary()?);
                            if self.eat_op(")") {
                                break;
                            }
                            if !self.eat_op(",") {
                                return Err("Expected ',' or ')' in function call".to_string());
                            }
                        }
                    }
                    Ok(FxExpr::Call(name, args))
                } else {
                    match name.as_str() {
                        "true" => Ok(FxExpr::Lit(Value::Bool(true))),
                        "false" => Ok(FxExpr::Lit(Value::Bool(false))),
                        "null" => Ok(FxExpr::Lit(Value::Null)),
                        _ => Ok(FxExpr::Name(name)),
                    }
                }
            }
            Some(FxTok::Op(ref op)) if op == "(" => {
                self.pos += 1;
                let expr = self.parse_ternary()?;
                if !self.eat_op(")") {
                    return Err("Expected closing ')'".to_string());
                }
                Ok(expr)
            }
            Some(other) => Err(format!("Unexpected token: {other:?}")),
            None => Err("Unexpected end of formula".to_string()),
        }
    }
}

fn eval_expr(expr: &FxExpr, row: &DbRowInput, prop_name_to_id: &HashMap<String, String>) -> Value {
    match expr {
        FxExpr::Lit(v) => v.clone(),
        FxExpr::Name(name) => {
            if let Some(id) = prop_name_to_id.get(name) {
                row.values.get(id).cloned().unwrap_or(Value::Null)
            } else {
                row.values.get(name).cloned().unwrap_or(Value::Null)
            }
        }
        FxExpr::Neg(inner) => value_to_f64(&eval_expr(inner, row, prop_name_to_id))
            .map(|n| json!(-n))
            .unwrap_or(Value::Null),
        FxExpr::Not(inner) => Value::Bool(!value_is_truthy(&eval_expr(inner, row, prop_name_to_id))),
        FxExpr::Ternary(c, a, b) => {
            if value_is_truthy(&eval_expr(c, row, prop_name_to_id)) {
                eval_expr(a, row, prop_name_to_id)
            } else {
                eval_expr(b, row, prop_name_to_id)
            }
        }
        FxExpr::Bin(op, a, b) => {
            let va = eval_expr(a, row, prop_name_to_id);
            let vb = eval_expr(b, row, prop_name_to_id);
            match op.as_str() {
                "&&" => Value::Bool(value_is_truthy(&va) && value_is_truthy(&vb)),
                "||" => Value::Bool(value_is_truthy(&va) || value_is_truthy(&vb)),
                "==" => Value::Bool(compare_values(&va, &vb) == Ordering::Equal),
                "!=" => Value::Bool(compare_values(&va, &vb) != Ordering::Equal),
                "<" => Value::Bool(compare_values(&va, &vb) == Ordering::Less),
                "<=" => Value::Bool(matches!(
                    compare_values(&va, &vb),
                    Ordering::Less | Ordering::Equal
                )),
                ">" => Value::Bool(compare_values(&va, &vb) == Ordering::Greater),
                ">=" => Value::Bool(matches!(
                    compare_values(&va, &vb),
                    Ordering::Greater | Ordering::Equal
                )),
                "+" => {
                    if let (Some(na), Some(nb)) = (value_to_f64(&va), value_to_f64(&vb)) {
                        json!(na + nb)
                    } else {
                        Value::String(format!("{}{}", value_to_string(&va), value_to_string(&vb)))
                    }
                }
                "-" => match (value_to_f64(&va), value_to_f64(&vb)) {
                    (Some(na), Some(nb)) => json!(na - nb),
                    _ => Value::Null,
                },
                "*" => match (value_to_f64(&va), value_to_f64(&vb)) {
                    (Some(na), Some(nb)) => json!(na * nb),
                    _ => Value::Null,
                },
                "/" => match (value_to_f64(&va), value_to_f64(&vb)) {
                    (Some(na), Some(nb)) if nb != 0.0 => json!(na / nb),
                    _ => Value::Null,
                },
                "%" => match (value_to_f64(&va), value_to_f64(&vb)) {
                    (Some(na), Some(nb)) if nb != 0.0 => json!(na % nb),
                    _ => Value::Null,
                },
                _ => Value::Null,
            }
        }
        FxExpr::Call(name, args) => {
            let fn_low = name.to_lowercase();
            match fn_low.as_str() {
                "id" => Value::String(row.id.clone()),
                "prop" => {
                    let key = args
                        .first()
                        .map(|a| value_to_string(&eval_expr(a, row, prop_name_to_id)))
                        .unwrap_or_default();
                    let resolved = prop_name_to_id.get(&key).unwrap_or(&key);
                    row.values.get(resolved).cloned().unwrap_or(Value::Null)
                }
                "if" => {
                    let cond = args
                        .first()
                        .map(|a| value_is_truthy(&eval_expr(a, row, prop_name_to_id)))
                        .unwrap_or(false);
                    if cond {
                        args.get(1)
                            .map(|a| eval_expr(a, row, prop_name_to_id))
                            .unwrap_or(Value::Null)
                    } else {
                        args.get(2)
                            .map(|a| eval_expr(a, row, prop_name_to_id))
                            .unwrap_or(Value::Null)
                    }
                }
                "ifs" => {
                    let mut i = 0usize;
                    while i + 1 < args.len() {
                        if value_is_truthy(&eval_expr(&args[i], row, prop_name_to_id)) {
                            return eval_expr(&args[i + 1], row, prop_name_to_id);
                        }
                        i += 2;
                    }
                    if args.len() % 2 == 1 {
                        eval_expr(&args[args.len() - 1], row, prop_name_to_id)
                    } else {
                        Value::Null
                    }
                }
                "and" => Value::Bool(
                    args.iter()
                        .all(|a| value_is_truthy(&eval_expr(a, row, prop_name_to_id))),
                ),
                "or" => Value::Bool(
                    args.iter()
                        .any(|a| value_is_truthy(&eval_expr(a, row, prop_name_to_id))),
                ),
                "not" => Value::Bool(
                    !args
                        .first()
                        .map(|a| value_is_truthy(&eval_expr(a, row, prop_name_to_id)))
                        .unwrap_or(false),
                ),
                "empty" => Value::Bool(
                    args.first()
                        .map(|a| value_is_empty(&eval_expr(a, row, prop_name_to_id)))
                        .unwrap_or(true),
                ),
                "concat" => Value::String(
                    args.iter()
                        .map(|a| value_to_string(&eval_expr(a, row, prop_name_to_id)))
                        .collect::<Vec<_>>()
                        .join(""),
                ),
                "join" => {
                    let sep = args
                        .get(1)
                        .map(|a| value_to_string(&eval_expr(a, row, prop_name_to_id)))
                        .unwrap_or_else(|| ", ".to_string());
                    match args.first().map(|a| eval_expr(a, row, prop_name_to_id)) {
                        Some(Value::Array(arr)) => Value::String(
                            arr.iter()
                                .map(value_to_string)
                                .collect::<Vec<_>>()
                                .join(&sep),
                        ),
                        Some(v) => Value::String(value_to_string(&v)),
                        None => Value::String(String::new()),
                    }
                }
                "format" => Value::String(
                    args.first()
                        .map(|a| value_to_string(&eval_expr(a, row, prop_name_to_id)))
                        .unwrap_or_default(),
                ),
                "lower" => Value::String(
                    args.first()
                        .map(|a| value_to_string(&eval_expr(a, row, prop_name_to_id)).to_lowercase())
                        .unwrap_or_default(),
                ),
                "upper" => Value::String(
                    args.first()
                        .map(|a| value_to_string(&eval_expr(a, row, prop_name_to_id)).to_uppercase())
                        .unwrap_or_default(),
                ),
                "trim" => Value::String(
                    args.first()
                        .map(|a| {
                            value_to_string(&eval_expr(a, row, prop_name_to_id))
                                .trim()
                                .to_string()
                        })
                        .unwrap_or_default(),
                ),
                "length" => match args.first().map(|a| eval_expr(a, row, prop_name_to_id)) {
                    Some(Value::Array(arr)) => json!(arr.len()),
                    Some(v) => json!(value_to_string(&v).chars().count()),
                    None => json!(0),
                },
                "contains" => {
                    let hay = args
                        .first()
                        .map(|a| eval_expr(a, row, prop_name_to_id))
                        .unwrap_or(Value::Null);
                    let needle = args
                        .get(1)
                        .map(|a| value_to_string(&eval_expr(a, row, prop_name_to_id)).to_lowercase())
                        .unwrap_or_default();
                    match hay {
                        Value::Array(arr) => Value::Bool(
                            arr.iter()
                                .any(|v| value_to_string(v).to_lowercase() == needle),
                        ),
                        v => Value::Bool(value_to_string(&v).to_lowercase().contains(&needle)),
                    }
                }
                "tonumber" => args
                    .first()
                    .and_then(|a| value_to_f64(&eval_expr(a, row, prop_name_to_id)))
                    .map(|n| json!(n))
                    .unwrap_or(Value::Null),
                "abs" => args
                    .first()
                    .and_then(|a| value_to_f64(&eval_expr(a, row, prop_name_to_id)))
                    .map(|n| json!(n.abs()))
                    .unwrap_or(Value::Null),
                "floor" => args
                    .first()
                    .and_then(|a| value_to_f64(&eval_expr(a, row, prop_name_to_id)))
                    .map(|n| json!(n.floor()))
                    .unwrap_or(Value::Null),
                "ceil" => args
                    .first()
                    .and_then(|a| value_to_f64(&eval_expr(a, row, prop_name_to_id)))
                    .map(|n| json!(n.ceil()))
                    .unwrap_or(Value::Null),
                "round" => {
                    let n = args
                        .first()
                        .and_then(|a| value_to_f64(&eval_expr(a, row, prop_name_to_id)));
                    let digits = args
                        .get(1)
                        .and_then(|a| value_to_f64(&eval_expr(a, row, prop_name_to_id)))
                        .unwrap_or(0.0)
                        .clamp(0.0, 12.0) as i32;
                    match n {
                        Some(v) => {
                            let scale = 10f64.powi(digits);
                            json!((v * scale).round() / scale)
                        }
                        None => Value::Null,
                    }
                }
                "sum" | "min" | "max" | "mean" | "median" => {
                    let mut nums = Vec::new();
                    for a in args {
                        let val = eval_expr(a, row, prop_name_to_id);
                        match val {
                            Value::Array(arr) => {
                                for item in arr {
                                    if let Some(n) = value_to_f64(&item) {
                                        nums.push(n);
                                    }
                                }
                            }
                            other => {
                                if let Some(n) = value_to_f64(&other) {
                                    nums.push(n);
                                }
                            }
                        }
                    }
                    if nums.is_empty() {
                        return Value::Null;
                    }
                    nums.sort_by(|a, b| a.partial_cmp(b).unwrap_or(Ordering::Equal));
                    match fn_low.as_str() {
                        "sum" => json!(nums.iter().sum::<f64>()),
                        "min" => json!(nums[0]),
                        "max" => json!(nums[nums.len() - 1]),
                        "mean" => json!(nums.iter().sum::<f64>() / nums.len() as f64),
                        "median" => {
                            let m = nums.len() / 2;
                            json!(if nums.len() % 2 == 0 {
                                (nums[m - 1] + nums[m]) / 2.0
                            } else {
                                nums[m]
                            })
                        }
                        _ => Value::Null,
                    }
                }
                _ => Value::Null,
            }
        }
    }
}

/// Evaluates a formula across all rows in parallel (when row count >= 128).
pub fn db_eval_formula_batch(req: &DbFormulaBatchRequest) -> DbFormulaBatchResponse {
    let tokens = match tokenize_formula(&req.expr) {
        Ok(t) => t,
        Err(err) => {
            return DbFormulaBatchResponse {
                values: HashMap::new(),
                error: Some(err),
            };
        }
    };
    if tokens.is_empty() {
        return DbFormulaBatchResponse {
            values: HashMap::new(),
            error: None,
        };
    }
    let mut parser = FxParser { tokens, pos: 0 };
    let ast = match parser.parse_ternary() {
        Ok(e) => e,
        Err(err) => {
            return DbFormulaBatchResponse {
                values: HashMap::new(),
                error: Some(err),
            };
        }
    };
    if parser.pos < parser.tokens.len() {
        return DbFormulaBatchResponse {
            values: HashMap::new(),
            error: Some("Unexpected trailing tokens in formula".to_string()),
        };
    }

    let values: HashMap<String, Value> = if req.rows.len() >= PARALLEL_THRESHOLD {
        req.rows
            .par_iter()
            .map(|r| (r.id.clone(), eval_expr(&ast, r, &req.prop_name_to_id)))
            .collect()
    } else {
        req.rows
            .iter()
            .map(|r| (r.id.clone(), eval_expr(&ast, r, &req.prop_name_to_id)))
            .collect()
    };

    DbFormulaBatchResponse {
        values,
        error: None,
    }
}

// ============================================================================
// Pure-Rust RFC-4180 CSV Parser
// ============================================================================

/// Parses UTF-8 CSV text into headers + rows handling quoted commas, escaped quotes, and CRLF.
pub fn db_parse_csv(input: &str) -> DbCsvParseResult {
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut current_row: Vec<String> = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let mut chars = input.chars().peekable();

    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    field.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                field.push(ch);
            }
        } else {
            match ch {
                '"' if field.is_empty() => {
                    in_quotes = true;
                }
                ',' => {
                    current_row.push(std::mem::take(&mut field));
                }
                '\r' => {
                    if chars.peek() == Some(&'\n') {
                        chars.next();
                    }
                    current_row.push(std::mem::take(&mut field));
                    rows.push(std::mem::take(&mut current_row));
                }
                '\n' => {
                    current_row.push(std::mem::take(&mut field));
                    rows.push(std::mem::take(&mut current_row));
                }
                _ => field.push(ch),
            }
        }
    }

    if !field.is_empty() || !current_row.is_empty() {
        current_row.push(field);
        rows.push(current_row);
    }

    // Trim trailing completely empty line
    while let Some(last) = rows.last() {
        if last.len() == 1 && last[0].is_empty() {
            rows.pop();
        } else {
            break;
        }
    }

    if rows.is_empty() {
        return DbCsvParseResult {
            headers: Vec::new(),
            rows: Vec::new(),
        };
    }

    let headers = rows.remove(0);
    DbCsvParseResult { headers, rows }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_rows() -> Vec<DbRowInput> {
        vec![
            DbRowInput {
                id: "r1".to_string(),
                values: BTreeMap::from([
                    ("title".to_string(), json!("Alpha")),
                    ("score".to_string(), json!(10)),
                    ("status".to_string(), json!("Done")),
                ]),
            },
            DbRowInput {
                id: "r2".to_string(),
                values: BTreeMap::from([
                    ("title".to_string(), json!("Beta")),
                    ("score".to_string(), json!(30)),
                    ("status".to_string(), json!("Todo")),
                ]),
            },
            DbRowInput {
                id: "r3".to_string(),
                values: BTreeMap::from([
                    ("title".to_string(), json!("Gamma")),
                    ("score".to_string(), json!(20)),
                    ("status".to_string(), json!("Done")),
                ]),
            },
        ]
    }

    #[test]
    fn query_filter_sort_group_calc_and_paginate() {
        let req = DbQueryRequest {
            rows: sample_rows(),
            filter: Some(DbFilterNode::Rule {
                id: "f1".to_string(),
                prop: "status".to_string(),
                op: "eq".to_string(),
                value: "Done".to_string(),
            }),
            sorts: vec![DbSortRule {
                prop: "score".to_string(),
                desc: true,
            }],
            search: None,
            group_by: Some("status".to_string()),
            calcs: vec![
                DbColCalcRequest {
                    prop: "score".to_string(),
                    fn_name: "sum".to_string(),
                },
                DbColCalcRequest {
                    prop: "score".to_string(),
                    fn_name: "average".to_string(),
                },
            ],
            offset: 0,
            limit: Some(1),
        };

        let res = db_query_view(&req);
        assert_eq!(res.total_rows, 3);
        assert_eq!(res.filtered_rows, 2);
        assert_eq!(res.rows.len(), 1);
        assert_eq!(res.rows[0].id, "r3");
        assert_eq!(res.groups.len(), 1);
        assert_eq!(res.calcs[0].value, json!(30.0));
        assert_eq!(res.calcs[1].value, json!(15.0));
    }

    #[test]
    fn formula_batch_evaluates_arithmetic_and_conditionals() {
        let res = db_eval_formula_batch(&DbFormulaBatchRequest {
            expr: "if(prop(\"Score\") >= 20, \"High\", \"Low\")".to_string(),
            rows: sample_rows(),
            prop_name_to_id: HashMap::from([("Score".to_string(), "score".to_string())]),
        });
        assert!(res.error.is_none());
        assert_eq!(res.values.get("r1"), Some(&json!("Low")));
        assert_eq!(res.values.get("r2"), Some(&json!("High")));
        assert_eq!(res.values.get("r3"), Some(&json!("High")));
    }

    #[test]
    fn csv_parser_handles_quotes_and_newlines() {
        let parsed = db_parse_csv("Name,Note\r\n\"A, B\",\"Said \"\"hi\"\"\"\r\nC,Plain\r\n");
        assert_eq!(parsed.headers, vec!["Name", "Note"]);
        assert_eq!(parsed.rows.len(), 2);
        assert_eq!(parsed.rows[0], vec!["A, B", "Said \"hi\""]);
        assert_eq!(parsed.rows[1], vec!["C", "Plain"]);
    }
}
