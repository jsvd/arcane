//! The sine and cosine of runtime/sim/trig.ts, operation by operation.
pub trait Exact {
    fn exact_sin(self) -> Self;
    fn exact_cos(self) -> Self;
}

impl Exact for f64 {
    fn exact_sin(self) -> f64 {
        wave(self, 0)
    }
    fn exact_cos(self) -> f64 {
        wave(self, 1)
    }
}

const HALF_PI: [f64; 3] = [1.5707963267341256, 6.077100506303966e-11, 2.0222662487959506e-21];

fn wave(x: f64, quarters: i64) -> f64 {
    let turns = round(x / (HALF_PI[0] + HALF_PI[1]));
    let r = x - turns * HALF_PI[0] - turns * HALF_PI[1] - turns * HALF_PI[2];
    let quarter = (turns as i64 + quarters) & 3;
    let z = r * r;
    let value = if quarter % 2 == 0 {
        r + r * z * (-1.0 / 6.0 + z * (1.0 / 120.0 + z * (-1.0 / 5040.0 + z * (1.0 / 362880.0 + z * (-1.0 / 39916800.0
            + z * (1.0 / 6227020800.0 + z * (-1.0 / 1307674368000.0 + z / 355687428096000.0)))))))
    } else {
        1.0 - z * (1.0 / 2.0 - z * (1.0 / 24.0 - z * (1.0 / 720.0 - z * (1.0 / 40320.0 - z * (1.0 / 3628800.0
            - z * (1.0 / 479001600.0 - z * (1.0 / 87178291200.0 - z / 20922789888000.0)))))))
    };
    if quarter < 2 { value } else { -value }
}

/// `Math.round`: half goes up.
fn round(x: f64) -> f64 {
    let down = x.floor();
    if x - down >= 0.5 { down + 1.0 } else { down }
}
