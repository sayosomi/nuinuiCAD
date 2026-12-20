//! Bounded exact binary64 predicates for tangent_angle; none of the
//! legacy path-distance or Extract station decisions use these helpers.

use super::bezier_math::Point;
fn fit(n: i128) -> Option<i128> {
    (n != i128::MIN).then_some(n)
}
fn add(a: i128, b: i128) -> Option<i128> {
    fit(a.checked_add(b)?)
}
fn sub(a: i128, b: i128) -> Option<i128> {
    fit(a.checked_sub(b)?)
}
fn mul(a: i128, b: i128) -> Option<i128> {
    fit(a.checked_mul(b)?)
}

fn dyadic(value: f64) -> Option<(i128, i32)> {
    if !value.is_finite() {
        return None;
    }
    let bits = value.to_bits();
    let exponent = ((bits >> 52) & 2047) as i32;
    let mut m = bits & ((1_u64 << 52) - 1);
    if exponent != 0 {
        m += 1_u64 << 52;
    }
    if m == 0 {
        return Some((0, 0));
    }
    let trailing = m.trailing_zeros();
    m >>= trailing;
    let e = (if exponent != 0 {
        exponent - 1075
    } else {
        -1074
    }) + trailing as i32;
    Some(((if bits >> 63 != 0 { -1 } else { 1 }) * m as i128, e))
}

fn align<const N: usize>(values: [f64; N]) -> Option<[i128; N]> {
    let mut pairs = [(0, 0); N];
    let mut exponent = None::<i32>;
    for (i, value) in values.into_iter().enumerate() {
        pairs[i] = dyadic(value)?;
        if pairs[i].0 != 0 {
            exponent = Some(exponent.map_or(pairs[i].1, |n| n.min(pairs[i].1)));
        }
    }
    let mut out = [0; N];
    for (i, (m, e)) in pairs.into_iter().enumerate() {
        if m == 0 {
            continue;
        }
        let shift = (e - exponent.unwrap_or(0)) as u32;
        if shift >= 127 {
            return None;
        }
        out[i] = mul(m, 1_i128 << shift)?;
    }
    Some(out)
}

pub(super) fn directed_collinearity(a: Point, b: Point, c: Point, d: Point) -> Option<bool> {
    let [ax, bx, cx, dx] = align([a.x, b.x, c.x, d.x])?;
    let [ay, by, cy, dy] = align([a.y, b.y, c.y, d.y])?;
    let (x, y, u, v) = (sub(bx, ax)?, sub(by, ay)?, sub(dx, cx)?, sub(dy, cy)?);
    if mul(x, v)? != mul(y, u)? {
        return Some(false);
    }
    if x != 0 && u != 0 {
        return Some((x > 0) == (u > 0));
    }
    if y != 0 && v != 0 {
        return Some((y > 0) == (v > 0));
    }
    None
}

pub(super) fn exact_radial_distance(a: f64, b: f64, radius: f64) -> Option<bool> {
    let [a, b, r] = align([a, b, radius])?;
    Some(sub(a, b)?.abs() == r)
}

pub(super) fn same_analytic_angle(
    a: f64,
    da: f64,
    oa: f64,
    b: f64,
    db: f64,
    ob: f64,
) -> Option<bool> {
    let [x, y, tx, u, v, tu, period] = align([a, da, oa, b, db, ob, 360.0])?;
    Some(sub(add(add(x, y)?, tx)?, add(add(u, v)?, tu)?)? % period == 0)
}
pub(super) fn inside_signed_sweep(
    radial: f64,
    start: f64,
    sweep: f64,
    radial_offset: f64,
) -> Option<bool> {
    let [p, dp, a, s, period] = align([radial, radial_offset, start, sweep, 360.0])?;
    let angle = add(p, dp)?;
    let d = (if s > 0 {
        sub(angle, a)?
    } else {
        sub(a, angle)?
    }) % period;
    let progress = if d < 0 { add(d, period)? } else { d };
    Some(progress > 0 && progress < s.abs())
}

fn gcd(mut a: i128, mut b: i128) -> i128 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a
}
fn primitive(mut p: Vec<i128>) -> Vec<i128> {
    while p.last() == Some(&0) {
        p.pop();
    }
    let factor = p.iter().fold(0, |v, n| gcd(v, n.abs()));
    if factor > 1 {
        p.iter_mut().for_each(|n| *n /= factor);
    }
    p
}
fn common_polynomial(mut x: Vec<i128>, mut y: Vec<i128>) -> Option<Vec<i128>> {
    while !y.is_empty() {
        if y.len() == 1 {
            return Some(vec![1]);
        }
        while x.len() >= y.len() {
            let a = *x.last()?;
            let b = *y.last()?;
            let shift = x.len() - y.len();
            x = primitive(
                x.iter()
                    .enumerate()
                    .map(|(i, c)| {
                        sub(
                            mul(*c, b)?,
                            if i < shift { 0 } else { mul(a, y[i - shift])? },
                        )
                    })
                    .collect::<Option<Vec<_>>>()?,
            );
        }
        (x, y) = (y, x);
    }
    Some(x)
}
fn root_after_zero(p: Vec<i128>) -> Option<bool> {
    if p.is_empty() {
        return Some(true);
    }
    let mut next = p.iter().skip_while(|a| **a == 0);
    let Some(c) = next.next().copied() else {
        return Some(true);
    };
    let Some(b) = next.next().copied() else {
        return Some(false);
    };
    let a = next.next().copied();
    let start = c.signum();
    let end = add(add(c, b)?, a.unwrap_or(0))?.signum();
    if end == 0 || start != end {
        return Some(true);
    }
    let Some(a) = a else {
        return Some(false);
    };
    let (mut n, mut d) = (-b, mul(2, a)?);
    if d < 0 {
        (n, d) = (-n, -d);
    }
    if !(0 < n && n < d) {
        return Some(false);
    }
    let turn = add(
        add(mul(mul(a, n)?, n)?, mul(mul(b, n)?, d)?)?,
        mul(mul(c, d)?, d)?,
    )?
    .signum();
    Some(turn == 0 || turn != start)
}
pub(super) fn cubic_has_second_endpoint_hit(
    at_start: bool,
    start: Point,
    c1: Point,
    c2: Point,
    end: Point,
) -> Option<bool> {
    let controls = if at_start {
        [start, c1, c2, end]
    } else {
        [end, c2, c1, start]
    };
    if controls
        .iter()
        .any(|p| !p.x.is_finite() || !p.y.is_finite())
    {
        return None;
    }
    // One-sided Bernstein controls exclude an interior repeat without
    // expanding exact coefficients. Require a distinct opposite endpoint.
    let one_side = |axis: fn(Point) -> f64| {
        let query = axis(controls[0]);
        let other = [axis(controls[1]), axis(controls[2]), axis(controls[3])];
        other[2] != query
            && (other.iter().all(|v| *v >= query) || other.iter().all(|v| *v <= query))
    };
    if one_side(|p| p.x) || one_side(|p| p.y) {
        return Some(false);
    }
    let axis = |f: fn(Point) -> f64| -> Option<Vec<i128>> {
        let [p, a, b, c] = align(controls.map(f))?;
        let (u, v, w) = (sub(a, p)?, sub(b, p)?, sub(c, p)?);
        Some(primitive(vec![
            mul(3, u)?,
            mul(3, sub(v, mul(2, u)?)?)?,
            add(sub(mul(3, u)?, mul(3, v)?)?, w)?,
        ]))
    };
    root_after_zero(common_polynomial(axis(|pt| pt.x)?, axis(|pt| pt.y)?)?)
}

#[derive(PartialEq, Eq)]
pub(super) enum CubicInteriorProof {
    NotAtStation,
    Unique,
    Repeat,
}

/// Synthetic division by u−numerator for u=denominator*t. A missing
/// factor proves the proposed parameter does not land on this coordinate.
fn remove_rational_root(p: &[i128], n: i128, d: i128) -> Option<Option<Vec<i128>>> {
    if p.is_empty() {
        return Some(Some(vec![]));
    }
    let degree = p.len() - 1;
    if degree == 0 {
        return Some(None);
    }
    let power = |e: usize| d.checked_pow(e as u32);
    let mut q = vec![p[degree]];
    for i in (1..degree).rev() {
        let coefficient = add(mul(p[i], power(degree - i)?)?, mul(n, q[0])?)?;
        q.insert(0, coefficient);
    }
    if add(mul(p[0], power(degree)?)?, mul(n, q[0])?)? != 0 {
        return Some(None);
    }
    Some(Some(primitive(
        q.iter()
            .enumerate()
            .map(|(i, v)| mul(*v, power(i)?))
            .collect::<Option<Vec<_>>>()?,
    )))
}

pub(super) fn certify_cubic_tangent_interior(
    start: Point,
    c1: Point,
    c2: Point,
    end: Point,
    query: Point,
    t: f64,
) -> Option<CubicInteriorProof> {
    use CubicInteriorProof::{NotAtStation, Repeat, Unique};
    if !(t > 0.0 && t < 1.0) {
        return Some(NotAtStation);
    }
    let (n, e) = dyadic(t)?;
    if e >= 0 || e <= -127 {
        return None;
    }
    let d = 1_i128 << (-e as u32);
    let factor = |f: fn(Point) -> f64| -> Option<Option<Vec<i128>>> {
        let [p, a, b, c, q] = align([start, c1, c2, end, query].map(f))?;
        let (u, v, w) = (sub(a, p)?, sub(b, p)?, sub(c, p)?);
        remove_rational_root(
            &primitive(vec![
                sub(p, q)?,
                mul(3, u)?,
                mul(3, sub(v, mul(2, u)?)?)?,
                add(sub(mul(3, u)?, mul(3, v)?)?, w)?,
            ]),
            n,
            d,
        )
    };
    let Some(x) = factor(|p| p.x)? else {
        return Some(NotAtStation);
    };
    let Some(y) = factor(|p| p.y)? else {
        return Some(NotAtStation);
    };
    let mut other = common_polynomial(x, y)?;
    while !other.is_empty() {
        let Some(next) = remove_rational_root(&other, n, d)? else {
            break;
        };
        other = next;
    }
    Some(if other.first() == Some(&0) || root_after_zero(other)? {
        Repeat
    } else {
        Unique
    })
}

/// The caller must already have proved this unique station. The numerator
/// has the same positive scale for both coordinates.
pub(super) fn first_exact_cubic_derivative(
    start: Point,
    c1: Point,
    c2: Point,
    end: Point,
    t: f64,
) -> Option<(u8, Point)> {
    if !(0.0..=1.0).contains(&t) {
        return None;
    }
    let (n, e) = dyadic(t)?;
    if e > 0 || e <= -127 {
        return None;
    }
    let d = 1_i128 << (-e as u32);
    let [ax, bx, cx, dx, ay, by, cy, dy] =
        align([start.x, c1.x, c2.x, end.x, start.y, c1.y, c2.y, end.y])?;
    let axis = |a, b, c, z| -> Option<[i128; 3]> {
        let (u, v, w) = (sub(b, a)?, sub(c, a)?, sub(z, a)?);
        Some([
            mul(3, u)?,
            mul(3, sub(v, mul(2, u)?)?)?,
            add(sub(mul(3, u)?, mul(3, v)?)?, w)?,
        ])
    };
    let x = axis(ax, bx, cx, dx)?;
    let y = axis(ay, by, cy, dy)?;
    let derivative = |[a, b, c]: [i128; 3], order| match order {
        1 => add(
            add(mul(mul(a, d)?, d)?, mul(mul(mul(2, b)?, n)?, d)?)?,
            mul(mul(mul(3, c)?, n)?, n)?,
        ),
        2 => add(mul(mul(2, b)?, d)?, mul(mul(6, c)?, n)?),
        _ => mul(6, c),
    };
    for order in 1..=3 {
        let (dx, dy) = (derivative(x, order)?, derivative(y, order)?);
        if dx != 0 || dy != 0 {
            return Some((
                order,
                Point {
                    x: dx as f64,
                    y: dy as f64,
                },
            ));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_tangent_cubic_bounds_and_cross_coordinate_root_identity() {
        let p = |x, y| Point { x, y };
        assert_eq!(
            cubic_has_second_endpoint_hit(
                true,
                p(0.0, 0.0),
                p(2_f64.powi(-900), 0.0),
                p(-2_f64.powi(900), 0.0),
                p(1.0, 0.0)
            ),
            None
        );
        let r = 1.0 - 2_f64.powi(-32);
        let c = [3.0 * r, 3.0 * r - 1.0, 2.0 * r - 2.0, 0.0];
        assert_eq!(
            cubic_has_second_endpoint_hit(
                false,
                p(c[0], c[0]),
                p(c[1], c[1]),
                p(c[2], c[2]),
                p(0.0, 0.0)
            ),
            Some(true)
        );
        assert_eq!(
            cubic_has_second_endpoint_hit(
                false,
                p(c[0], 7.0),
                p(c[1], 1.0),
                p(c[2], 2.0),
                p(0.0, 0.0)
            ),
            Some(false)
        );
    }
}
