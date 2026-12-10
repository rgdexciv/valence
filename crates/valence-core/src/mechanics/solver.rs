//! Live energy minimiser. Each step follows the negative gradient; FIRE (fast inertial
//! relaxation) adds momentum that is cut the moment it stops going downhill, so an edited
//! molecule visibly wiggles into its new minimum instead of crawling there.

use crate::mechanics::forcefield::ForceField;

const DT0: f64 = 0.012;
const DT_MAX: f64 = 0.045;
const ALPHA0: f64 = 0.12;
/// Largest move of one atom in one step, angstrom.
const MAX_STEP: f64 = 0.12;

#[derive(Clone, Default)]
pub struct Solver {
    v: Vec<f64>,
    g: Vec<f64>,
    pub pinned: Vec<bool>,
    dt: f64,
    alpha: f64,
    npos: u32,
    pub energy: f64,
    /// Largest force on any free atom, kcal/mol/angstrom.
    pub fmax: f64,
    pub settled: bool,
    /// Convergence threshold on `fmax`.
    pub ftol: f64,
    pub steps: u64,
}

impl Solver {
    pub fn new(n: usize) -> Solver {
        Solver {
            v: vec![0.0; n * 3],
            g: vec![0.0; n * 3],
            pinned: vec![false; n],
            dt: DT0,
            alpha: ALPHA0,
            npos: 0,
            energy: 0.0,
            fmax: 0.0,
            settled: n == 0,
            ftol: 0.05,
            steps: 0,
        }
    }

    /// Start relaxing again after an edit.
    pub fn wake(&mut self) {
        self.settled = false;
        self.dt = DT0;
        self.alpha = ALPHA0;
        self.npos = 0;
    }

    /// Run up to `steps` descent steps on coordinates `x`. Stops early once settled.
    pub fn run(&mut self, ff: &mut ForceField, x: &mut [f64], steps: usize) {
        let n = x.len() / 3;
        if self.v.len() != x.len() {
            self.v = vec![0.0; x.len()];
            self.g = vec![0.0; x.len()];
            self.pinned.resize(n, false);
        }
        for _ in 0..steps {
            self.energy = ff.energy_grad(x, &mut self.g);
            self.steps += 1;
            let (mut p, mut vv, mut ff2, mut fmax2) = (0.0, 0.0, 0.0, 0.0f64);
            for a in 0..n {
                let k = a * 3;
                if self.pinned[a] {
                    for c in 0..3 {
                        self.g[k + c] = 0.0;
                        self.v[k + c] = 0.0;
                    }
                    continue;
                }
                let mut f2 = 0.0;
                for c in 0..3 {
                    let f = -self.g[k + c];
                    p += f * self.v[k + c];
                    vv += self.v[k + c] * self.v[k + c];
                    f2 += f * f;
                }
                ff2 += f2;
                fmax2 = fmax2.max(f2);
            }
            self.fmax = fmax2.sqrt();
            if self.fmax < self.ftol {
                self.settled = true;
                for v in self.v.iter_mut() {
                    *v = 0.0;
                }
                return;
            }
            if p > 0.0 {
                let (vn, fn_) = (vv.sqrt(), ff2.sqrt().max(1e-12));
                for k in 0..x.len() {
                    self.v[k] = (1.0 - self.alpha) * self.v[k] - self.alpha * vn * self.g[k] / fn_;
                }
                self.npos += 1;
                if self.npos > 5 {
                    self.dt = (self.dt * 1.1).min(DT_MAX);
                    self.alpha *= 0.99;
                }
            } else {
                for v in self.v.iter_mut() {
                    *v = 0.0;
                }
                self.dt = (self.dt * 0.5).max(1e-4);
                self.alpha = ALPHA0;
                self.npos = 0;
            }
            for a in 0..n {
                if self.pinned[a] {
                    continue;
                }
                let k = a * 3;
                let mut d = [0.0; 3];
                let mut d2 = 0.0;
                for c in 0..3 {
                    self.v[k + c] -= self.dt * self.g[k + c];
                    d[c] = self.dt * self.v[k + c];
                    d2 += d[c] * d[c];
                }
                let s = if d2 > MAX_STEP * MAX_STEP { MAX_STEP / d2.sqrt() } else { 1.0 };
                for c in 0..3 {
                    x[k + c] += d[c] * s;
                }
                if s < 1.0 {
                    for c in 0..3 {
                        self.v[k + c] *= s;
                    }
                }
            }
        }
    }

    /// Headless minimisation to a force tolerance. Returns the number of steps taken.
    pub fn minimize(&mut self, ff: &mut ForceField, x: &mut [f64], max_steps: usize, ftol: f64) -> usize {
        let keep = self.ftol;
        self.ftol = ftol;
        self.wake();
        let start = self.steps;
        let mut left = max_steps;
        while left > 0 && !self.settled {
            let chunk = left.min(50);
            self.run(ff, x, chunk);
            left -= chunk;
        }
        self.ftol = keep;
        (self.steps - start) as usize
    }
}
