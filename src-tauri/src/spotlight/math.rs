//! Safe pure-Rust arithmetic evaluator for instant Spotlight calculations (no scripting/shell).

#[derive(Clone, Copy, PartialEq)]
enum Tok {
    Num(f64),
    Plus,
    Minus,
    Mul,
    Div,
    LParen,
    RParen,
}

fn tokenize(s: &str) -> Option<(Vec<Tok>, bool)> {
    let bytes = s.as_bytes();
    let mut out = Vec::new();
    let mut has_op = false;
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if b.is_ascii_whitespace() {
            i += 1;
            continue;
        }
        match b {
            b'+' => {
                out.push(Tok::Plus);
                has_op = true;
                i += 1;
            }
            b'-' => {
                out.push(Tok::Minus);
                let unary = out.len() == 1
                    || matches!(
                        out.get(out.len().wrapping_sub(2)),
                        Some(Tok::Plus | Tok::Minus | Tok::Mul | Tok::Div | Tok::LParen)
                    );
                if !unary {
                    has_op = true;
                }
                i += 1;
            }
            b'*' | b'x' | b'X' => {
                out.push(Tok::Mul);
                has_op = true;
                i += 1;
            }
            b'/' => {
                out.push(Tok::Div);
                has_op = true;
                i += 1;
            }
            b'(' => {
                out.push(Tok::LParen);
                i += 1;
            }
            b')' => {
                out.push(Tok::RParen);
                i += 1;
            }
            b'0'..=b'9' | b'.' => {
                let start = i;
                let mut dots = 0;
                while i < bytes.len() && (bytes[i].is_ascii_digit() || bytes[i] == b'.') {
                    if bytes[i] == b'.' {
                        dots += 1;
                    }
                    i += 1;
                }
                if dots > 1 {
                    return None;
                }
                let mut num: f64 = s[start..i].parse().ok()?;
                if i < bytes.len() && bytes[i] == b'%' {
                    num /= 100.0;
                    has_op = true;
                    i += 1;
                }
                out.push(Tok::Num(num));
            }
            _ => return None,
        }
    }
    Some((out, has_op))
}

struct Parser<'a> {
    toks: &'a [Tok],
    pos: usize,
}

impl<'a> Parser<'a> {
    fn peek(&self) -> Option<Tok> {
        self.toks.get(self.pos).copied()
    }

    fn parse_expr(&mut self) -> Option<f64> {
        let mut lhs = self.parse_term()?;
        while let Some(tok) = self.peek() {
            match tok {
                Tok::Plus => {
                    self.pos += 1;
                    lhs += self.parse_term()?;
                }
                Tok::Minus => {
                    self.pos += 1;
                    lhs -= self.parse_term()?;
                }
                _ => break,
            }
        }
        Some(lhs)
    }

    fn parse_term(&mut self) -> Option<f64> {
        let mut lhs = self.parse_factor()?;
        while let Some(tok) = self.peek() {
            match tok {
                Tok::Mul => {
                    self.pos += 1;
                    lhs *= self.parse_factor()?;
                }
                Tok::Div => {
                    self.pos += 1;
                    let rhs = self.parse_factor()?;
                    if rhs == 0.0 {
                        return None;
                    }
                    lhs /= rhs;
                }
                _ => break,
            }
        }
        Some(lhs)
    }

    fn parse_factor(&mut self) -> Option<f64> {
        match self.peek()? {
            Tok::Num(n) => {
                self.pos += 1;
                Some(n)
            }
            Tok::Minus => {
                self.pos += 1;
                Some(-self.parse_factor()?)
            }
            Tok::Plus => {
                self.pos += 1;
                self.parse_factor()
            }
            Tok::LParen => {
                self.pos += 1;
                let v = self.parse_expr()?;
                if self.peek() != Some(Tok::RParen) {
                    return None;
                }
                self.pos += 1;
                Some(v)
            }
            _ => None,
        }
    }
}

pub(crate) fn format_number(val: f64) -> Option<String> {
    if !val.is_finite() {
        return None;
    }
    let rounded = (val * 1_000_000.0).round() / 1_000_000.0;
    let clean = if rounded.abs() < 1e-9 { 0.0 } else { rounded };
    if (clean.fract()).abs() < 1e-9 && clean.abs() < 1e15 {
        Some(format!("{}", clean.round() as i64))
    } else {
        let s = format!("{clean:.6}");
        Some(s.trim_end_matches('0').trim_end_matches('.').to_string())
    }
}

/// Evaluates simple arithmetic expressions such as `250 * 12 + 40`, `(100 + 20) / 3`, or `15% * 200`.
pub(crate) fn eval_math(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 80 {
        return None;
    }
    let (toks, has_op) = tokenize(trimmed)?;
    if !has_op || toks.is_empty() {
        return None;
    }
    let mut p = Parser { toks: &toks, pos: 0 };
    let res = p.parse_expr()?;
    if p.pos != toks.len() {
        return None;
    }
    format_number(res)
}

#[cfg(test)]
mod tests {
    use super::eval_math;

    #[test]
    fn evaluates_basic_and_parenthesized_expressions() {
        assert_eq!(eval_math("250 * 12 + 40").as_deref(), Some("3040"));
        assert_eq!(eval_math("(100 + 20) / 3").as_deref(), Some("40"));
        assert_eq!(eval_math("10 / 4").as_deref(), Some("2.5"));
        assert_eq!(eval_math("20% * 150").as_deref(), Some("30"));
        assert_eq!(eval_math("-5 + 12").as_deref(), Some("7"));
    }

    #[test]
    fn rejects_non_math_and_division_by_zero() {
        assert_eq!(eval_math("42"), None);
        assert_eq!(eval_math("10 / 0"), None);
        assert_eq!(eval_math("downloads"), None);
        assert_eq!(eval_math("2 + "), None);
    }
}
