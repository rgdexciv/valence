//! Small fixed-size vector helpers used in the hot paths (force field, builders).

pub type V3 = [f64; 3];

#[inline]
pub fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
#[inline]
pub fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
#[inline]
pub fn scale(a: V3, s: f64) -> V3 {
    [a[0] * s, a[1] * s, a[2] * s]
}
#[inline]
pub fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
#[inline]
pub fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
#[inline]
pub fn norm(a: V3) -> f64 {
    dot(a, a).sqrt()
}
#[inline]
pub fn dist(a: V3, b: V3) -> f64 {
    norm(sub(a, b))
}
/// Unit vector; a degenerate input falls back to +x so callers never see NaN.
pub fn unit(a: V3) -> V3 {
    let n = norm(a);
    if n < 1e-12 {
        [1.0, 0.0, 0.0]
    } else {
        scale(a, 1.0 / n)
    }
}
/// Any unit vector perpendicular to `a`.
pub fn perp(a: V3) -> V3 {
    let t = if a[0].abs() < 0.9 { [1.0, 0.0, 0.0] } else { [0.0, 1.0, 0.0] };
    unit(cross(a, t))
}
/// Rodrigues rotation of `v` about the unit `axis`.
pub fn rotate(v: V3, axis: V3, ang: f64) -> V3 {
    let (s, c) = ang.sin_cos();
    add(
        add(scale(v, c), scale(cross(axis, v), s)),
        scale(axis, dot(axis, v) * (1.0 - c)),
    )
}
#[inline]
pub fn triple(a: V3, b: V3, c: V3) -> f64 {
    dot(a, cross(b, c))
}
/// Angle a-b-c at `b`, radians.
pub fn angle(a: V3, b: V3, c: V3) -> f64 {
    let u = unit(sub(a, b));
    let v = unit(sub(c, b));
    dot(u, v).clamp(-1.0, 1.0).acos()
}
/// IUPAC dihedral p0-p1-p2-p3 in radians, range (-pi, pi].
pub fn dihedral(p0: V3, p1: V3, p2: V3, p3: V3) -> f64 {
    let b1 = sub(p1, p0);
    let b2 = sub(p2, p1);
    let b3 = sub(p3, p2);
    let n1 = cross(b1, b2);
    let n2 = cross(b2, b3);
    let y = norm(b2) * dot(b1, n2);
    let x = dot(n1, n2);
    y.atan2(x)
}
/// Wrap an angle difference into (-pi, pi].
pub fn wrap(a: f64) -> f64 {
    let mut a = a % (2.0 * std::f64::consts::PI);
    if a > std::f64::consts::PI {
        a -= 2.0 * std::f64::consts::PI;
    }
    if a <= -std::f64::consts::PI {
        a += 2.0 * std::f64::consts::PI;
    }
    a
}
