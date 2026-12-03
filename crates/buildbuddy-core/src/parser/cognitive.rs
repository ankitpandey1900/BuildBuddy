//! Cognitive complexity (G. Ann Campbell, SonarSource, 2017): how hard a function is to read.
//! Unlike cyclomatic complexity it charges extra for nesting, and a flat `switch` costs 1, not 1 per case.

use tree_sitter::Node;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Lang {
    TypeScript,
    Python,
}

fn is_nested_function(kind: &str, lang: Lang) -> bool {
    match lang {
        Lang::TypeScript => matches!(kind, "arrow_function" | "function_expression" | "function" | "function_declaration" | "method_definition"),
        Lang::Python => matches!(kind, "lambda" | "function_definition"),
    }
}

/// Structures that add 1 plus the current nesting level, and nest their bodies.
fn is_nesting_structure(kind: &str, lang: Lang) -> bool {
    match lang {
        Lang::TypeScript => matches!(
            kind,
            "if_statement" | "switch_statement" | "for_statement" | "for_in_statement" | "while_statement" | "do_statement" | "catch_clause" | "ternary_expression"
        ),
        Lang::Python => matches!(
            kind,
            "if_statement" | "for_statement" | "while_statement" | "except_clause" | "conditional_expression" | "match_statement"
        ),
    }
}

/// `else` / `else if` / `elif` cost 1 but no nesting penalty.
fn is_flat_branch(node: Node, lang: Lang) -> bool {
    match lang {
        Lang::TypeScript => node.kind() == "else_clause",
        Lang::Python => matches!(node.kind(), "elif_clause" | "else_clause"),
    }
}

/// Operator of a boolean binary expression (`&&`, `||`, `??`, `and`, `or`), if it is one.
fn boolean_operator(node: Node, src: &[u8], lang: Lang) -> Option<String> {
    let kind = node.kind();
    let is_binary = match lang {
        Lang::TypeScript => kind == "binary_expression",
        Lang::Python => kind == "boolean_operator",
    };
    if !is_binary {
        return None;
    }
    let op = node.child_by_field_name("operator")?;
    let text = op.utf8_text(src).ok()?.to_string();
    matches!(text.as_str(), "&&" | "||" | "??" | "and" | "or").then_some(text)
}

fn walk(node: Node, src: &[u8], lang: Lang, nesting: usize, score: &mut usize) {
    let mut cursor = node.walk();
    for child in node.named_children(&mut cursor) {
        let kind = child.kind();
        if is_nested_function(kind, lang) {
            walk(child, src, lang, nesting + 1, score);
            continue;
        }
        if is_flat_branch(child, lang) {
            // `else if`: the inner if_statement is charged as a flat branch, not a nested one.
            let inner_if = (lang == Lang::TypeScript)
                .then(|| child.named_child(0))
                .flatten()
                .filter(|n| n.kind() == "if_statement");
            *score += 1;
            match inner_if {
                Some(if_node) => walk(if_node, src, lang, nesting, score),
                None => walk(child, src, lang, nesting, score),
            }
            continue;
        }
        if is_nesting_structure(kind, lang) {
            *score += 1 + nesting;
            walk(child, src, lang, nesting + 1, score);
            continue;
        }
        if let Some(op) = boolean_operator(child, src, lang) {
            // One point per run of the same operator: `a && b && c` = 1, `a && b || c` = 2.
            let parent_same = child
                .parent()
                .and_then(|p| boolean_operator(p, src, lang))
                .is_some_and(|parent_op| parent_op == op);
            if !parent_same {
                *score += 1;
            }
        }
        walk(child, src, lang, nesting, score);
    }
}

/// Cognitive complexity of a function body.
pub fn cognitive_complexity(body: Node, src: &[u8], lang: Lang) -> usize {
    let mut score = 0;
    walk(body, src, lang, 0, &mut score);
    score
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ts_score(code: &str) -> usize {
        let mut parser = tree_sitter::Parser::new();
        parser.set_language(&tree_sitter_typescript::language_typescript()).unwrap();
        let tree = parser.parse(code, None).unwrap();
        let func = tree.root_node().named_child(0).unwrap();
        cognitive_complexity(func.child_by_field_name("body").unwrap(), code.as_bytes(), Lang::TypeScript)
    }

    fn py_score(code: &str) -> usize {
        let mut parser = tree_sitter::Parser::new();
        parser.set_language(&tree_sitter_python::language()).unwrap();
        let tree = parser.parse(code, None).unwrap();
        let func = tree.root_node().named_child(0).unwrap();
        cognitive_complexity(func.child_by_field_name("body").unwrap(), code.as_bytes(), Lang::Python)
    }

    #[test]
    fn flat_switch_is_cheap_and_nesting_is_expensive() {
        // A 4-way switch: 1, however many cases (cyclomatic would say 5).
        let flat = "function f(x) { switch (x) { case 1: return 'a'; case 2: return 'b'; case 3: return 'c'; default: return 'd'; } }";
        assert_eq!(ts_score(flat), 1);

        // if (+1) > for (+2) > if (+3) = 6
        let nested = "function f(xs) { if (xs) { for (const x of xs) { if (x) { go(x); } } } }";
        assert_eq!(ts_score(nested), 6);

        // if (+1), else if (+1), else (+1), `a && b && c` (+1), `|| d` (+1) = 5
        let chain = "function f(a, b, c, d) { if (a && b && c || d) { x(); } else if (b) { y(); } else { z(); } }";
        assert_eq!(ts_score(chain), 5);
    }

    #[test]
    fn python_elif_and_nesting() {
        // if (+1), elif (+1), else (+1), nested for (+2), `and` (+1) = 6
        let code = "def f(a, b, xs):\n    if a and b:\n        for x in xs:\n            pass\n    elif b:\n        pass\n    else:\n        pass\n";
        assert_eq!(py_score(code), 6);
    }
}
