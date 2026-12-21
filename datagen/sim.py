"""Simulate a CAT 352 excavator loading John Deere 460E articulated dump trucks from a bank, and record what a site
viewer shows.

MuJoCo carries the arm: swing, boom, stick and bucket joints, with position actuators whose force limits stand in
for the hydraulic relief valves. Each control tick plans the bucket in task space, solves the boom and stick by
inverse kinematics and hands the joint targets to the actuators. The soil lives outside MuJoCo, in a 0.4 m
heightfield of the site:
  1. When the bucket teeth sit below the ground, the script lowers the cells under the cutting edge to the teeth
     and adds the removed bank volume, swollen by 25 %, to the bucket.
  2. The soil pushes back against the teeth in proportion to the cut depth and the local hardness. A rock lens in
     the bank is six times harder, so passes through it stall at the relief pressure and come up short.
  3. Payload weight hangs on the bucket. Hard swings spill some of a heaped bucket onto the ground.
  4. Dumping moves the bucket's load into the truck when the teeth are over its body.

Per frame (10 Hz): joint positions, targets and actuator torques, cylinder pressures, the bucket tip, the bucket
fill, the truck payload and the truck's position on the haul road. Per truck: the passes, the dumps, the events and
the heightfield cells that changed. Writes ../ax/public/data/sim.json with frames packed by `pack`.
"""

import json
import math
from pathlib import Path

import mujoco
import numpy as np

OUT = Path(__file__).parent.parent / "ax" / "public" / "data" / "sim.json"
RNG = np.random.default_rng(352)

# excavator geometry (m), measured in the swing plane from the swing axis at ground level
PIN_R, PIN_Z = 0.85, 2.15
L1, L2, L3 = 7.0, 3.35, 1.85
WIDTH = 1.8
RATED, HEAPED_MAX = 3.4, 3.9
SWELL, LOOSE_T = 1.25, 1.65
FLOOR = -0.25

# relief torque = 350 bar x cylinder area x moment arm
CYL = {"boom": (2 * math.pi * 0.1**2, 1.2), "stick": (math.pi * 0.1**2, 1.0), "bucket": (math.pi * 0.09**2, 0.7)}
RELIEF_BAR = 350.0
TAU_MAX = {k: RELIEF_BAR * 1e5 * a * r for k, (a, r) in CYL.items()}
TAU_MAX["swing"] = 8.0e5
# joint servo gains, N·m per rad and per rad/s
KP = {"swing": 9e6, "boom": 3e7, "stick": 1.5e7, "bucket": 6e6}
KD = {"swing": 5e6, "boom": 6e6, "stick": 2.5e6, "bucket": 6e5}

# truck: John Deere 460E, rated 41 t; body footprint behind the articulation joint
TRUCK_RATED = 41.0
BODY = (-6.0, -0.6, 1.65)
BODY_TOP = 3.4

# site heightfield
X0, Y0, CELL, NX, NY = -16.0, -20.0, 0.4, 120, 100

XML = f"""
<mujoco model="cat352">
  <compiler angle="radian" autolimits="true"/>
  <option timestep="0.004" integrator="implicitfast"/>
  <worldbody>
    <body name="upper" pos="0 0 1.3">
      <joint name="swing" type="hinge" axis="0 0 1" damping="4e5" armature="2e5"/>
      <geom type="box" size="1.9 1.55 0.65" pos="-1.0 0 0.65" mass="27000"/>
      <body name="boom" pos="{PIN_R} 0 {PIN_Z - 1.3}">
        <joint name="boom" type="hinge" axis="0 -1 0" range="-0.95 1.3" damping="3e5"/>
        <geom type="capsule" fromto="0 0 0 {L1} 0 0" size="0.35" mass="6200"/>
        <body name="stick" pos="{L1} 0 0">
          <joint name="stick" type="hinge" axis="0 -1 0" range="-2.8 -0.35" damping="1.5e5"/>
          <geom type="capsule" fromto="0 0 0 {L2} 0 0" size="0.25" mass="3300"/>
          <body name="bucket" pos="{L2} 0 0">
            <joint name="bucket" type="hinge" axis="0 -1 0" range="-3.7 0.7" damping="5e4"/>
            <geom type="box" size="0.75 0.9 0.4" pos="0.9 0 0" mass="2900"/>
            <site name="tip" pos="{L3} 0 0"/>
            <site name="load" pos="0.9 0 0"/>
          </body>
        </body>
      </body>
    </body>
  </worldbody>
  <actuator>
    <general name="swing" joint="swing" biastype="affine" gainprm="{KP['swing']}" biasprm="0 -{KP['swing']} -{KD['swing']}" forcerange="-{TAU_MAX['swing']} {TAU_MAX['swing']}"/>
    <general name="boom" joint="boom" biastype="affine" gainprm="{KP['boom']}" biasprm="0 -{KP['boom']} -{KD['boom']}" forcerange="-{TAU_MAX['boom']} {TAU_MAX['boom']}"/>
    <general name="stick" joint="stick" biastype="affine" gainprm="{KP['stick']}" biasprm="0 -{KP['stick']} -{KD['stick']}" forcerange="-{TAU_MAX['stick']} {TAU_MAX['stick']}"/>
    <general name="bucket" joint="bucket" biastype="affine" gainprm="{KP['bucket']}" biasprm="0 -{KP['bucket']} -{KD['bucket']}" forcerange="-{TAU_MAX['bucket']} {TAU_MAX['bucket']}"/>
  </actuator>
</mujoco>
"""

JOINTS = ["swing", "boom", "stick", "bucket"]

# where the machine stands: x and ground height of the swing axis, moved by `tram`
BASE = [0.0, 0.0]


def smooth(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


def minjerk(s):
    s = min(1.0, max(0.0, s))
    return s**3 * (10 - 15 * s + 6 * s * s)


def make_terrain():
    xs = X0 + (np.arange(NX) + 0.5) * CELL
    ys = Y0 + (np.arange(NY) + 0.5) * CELL
    X, Y = np.meshgrid(xs, ys)
    ph = RNG.uniform(0, 2 * math.pi, 8)
    noise = 0.08 * np.sin(X / 2.3 + ph[0]) * np.cos(Y / 3.1 + ph[1]) + 0.05 * np.sin(X / 1.1 + Y / 1.7 + ph[2])
    rise = 4.2 * smooth((X - 5.2) / 5.5)
    side = smooth((5.3 - Y) / 1.8) * smooth((Y + 17) / 3)
    swell = 0.5 * np.sin(X / 3.3 + ph[3]) * np.cos(Y / 4.1 + ph[4]) * smooth((X - 9) / 3)
    gully = -0.7 * np.exp(-(((Y + 9) / 1.6) ** 2)) * smooth((X - 8) / 4)
    H = noise + (rise + swell + gully) * side + 0.12 * np.sin(X / 0.9 + ph[5]) * np.sin(Y / 1.3 + ph[6]) * (rise > 0.5) * side
    road = smooth((Y - 5.0) / 0.8) * smooth((11.0 - Y) / 0.6)
    H = H * (1 - road) + road * 0.02 * np.sin(X / 4 + ph[7])
    H += 0.9 * np.exp(-(((Y - 11.6) / 0.55) ** 2))
    pad = smooth((np.hypot(X, Y) - 4.6) / 1.4)
    H = H * pad
    return H


ROCK = (10.6, -3.4, 2.3, 2.4)


def hardness(x, y, z):
    """Soil resistance multiplier: 8 inside the rock lens (center x, y, radius, top), 1 elsewhere."""
    cx, cy, r, top = ROCK
    if math.hypot(x - cx, y - cy) < r and z < top:
        return 8.0
    return 1.0


class Site:
    def __init__(self):
        self.H = make_terrain()
        self.H0 = self.H.copy()
        self.changed: dict[int, float] = {}

    def idx(self, x, y):
        return int((x - X0) / CELL), int((y - Y0) / CELL)

    def at(self, x, y):
        fx, fy = (x - X0) / CELL - 0.5, (y - Y0) / CELL - 0.5
        ix, iy = int(math.floor(fx)), int(math.floor(fy))
        ix, iy = min(max(ix, 0), NX - 2), min(max(iy, 0), NY - 2)
        u, v = min(max(fx - ix, 0), 1), min(max(fy - iy, 0), 1)
        H = self.H
        return (H[iy, ix] * (1 - u) + H[iy, ix + 1] * u) * (1 - v) + (H[iy + 1, ix] * (1 - u) + H[iy + 1, ix + 1] * u) * v

    def profile(self, psi, rs, half=0.6):
        """Ground height along a heading from the machine, in machine coordinates."""
        c, s = math.cos(psi), math.sin(psi)
        ox, oz = BASE
        out = []
        for r in rs:
            hs = [self.at(ox + r * c - w * s, r * s + w * c) for w in (-half, 0.0, half)]
            out.append(sum(hs) / 3 - oz)
        return np.array(out)

    def reachable_volume(self):
        rs = np.arange(5.6, 9.0, 0.2)
        tot = 0.0
        for psi in np.arange(-0.65, 0.46, 0.05):
            prof = self.profile(psi, rs, 0.0)
            tot += float(np.sum(np.clip(prof - FLOOR, 0, None))) * 0.2 * (rs.mean() * 0.05)
        return tot

    def cut(self, tip, psi, zcut, room):
        """Lowers the cells under the cutting edge to `zcut` and returns the bank volume removed, up to `room`."""
        c, s = math.cos(psi), math.sin(psi)
        side = (-s, c)
        removed = 0.0
        ix0, iy0 = self.idx(tip[0], tip[1])
        for iy in range(max(0, iy0 - 4), min(NY, iy0 + 5)):
            for ix in range(max(0, ix0 - 4), min(NX, ix0 + 5)):
                cx, cy = X0 + (ix + 0.5) * CELL, Y0 + (iy + 0.5) * CELL
                dx, dy = cx - tip[0], cy - tip[1]
                along = dx * c + dy * s
                lat = dx * side[0] + dy * side[1]
                if abs(lat) > WIDTH / 2 or not (-0.15 <= along <= 0.45):
                    continue
                dz = self.H[iy, ix] - zcut
                if dz <= 0.005:
                    continue
                v = dz * CELL * CELL
                if removed + v > room:
                    dz = (room - removed) / (CELL * CELL)
                    v = room - removed
                self.H[iy, ix] -= dz
                self.changed[iy * NX + ix] = self.H[iy, ix]
                removed += v
                if removed >= room:
                    return removed
        return removed

    def drop(self, x, y, vol):
        ix, iy = self.idx(x, y)
        cells = [(iy + j, ix + i) for j in (-1, 0, 1) for i in (-1, 0, 1) if 0 <= iy + j < NY and 0 <= ix + i < NX]
        dz = vol / (len(cells) * CELL * CELL)
        for cy, cx in cells:
            self.H[cy, cx] += dz
            self.changed[cy * NX + cx] = self.H[cy, cx]


def ik(psi, wr, wz, a3):
    dr, dz = wr - PIN_R, wz - PIN_Z
    d = min(max(math.hypot(dr, dz), abs(L1 - L2) + 0.05), L1 + L2 - 0.05)
    base = math.atan2(dz, dr)
    t1 = base + math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))
    t2 = -(math.pi - math.acos((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2)))
    return [psi, t1, t2, a3 - (t1 + t2)]


def fk_tip(q):
    psi, t1, t2, t3 = q
    a2, a3 = t1 + t2, t1 + t2 + t3
    r = PIN_R + L1 * math.cos(t1) + L2 * math.cos(a2) + L3 * math.cos(a3)
    z = PIN_Z + L1 * math.sin(t1) + L2 * math.sin(a2) + L3 * math.sin(a3)
    return r, z


class Seg:
    """A stretch of motion: phase, duration and a function from 0..1 to (psi, wrist r, wrist z, bucket angle).
    A segment with `build` gets its function when it starts, from the target the previous segment ended on."""

    def __init__(self, phase, dur, fn, k, build=None, name=""):
        self.phase, self.dur, self.fn, self.k, self.build, self.name = phase, dur, fn, k, build, name


def lerp(a, b, s):
    return a + (b - a) * s


def wrist_of(tr, tz, a3):
    return tr - L3 * math.cos(a3), tz - L3 * math.sin(a3)


CARRY, OPEN, DIG0, DIG1 = math.radians(-205), math.radians(-70), math.radians(-100), math.radians(-150)


def dig_span(prof, rs):
    """Start and end radius of a drag along one heading: from as far out as the arm reaches over the bank, in to just
    inside the toe of the face."""
    face = next((r for r, h in zip(rs, prof) if h > FLOOR + 0.4), 8.0)
    r_s = min(10.4, face + 3.4)
    while r_s > 6.8:
        h = float(np.interp(r_s, rs, prof))
        wr, wz = wrist_of(r_s + 0.3, h + 0.5, DIG0)
        if math.hypot(wr - PIN_R, wz - PIN_Z) <= 9.9:
            break
        r_s -= 0.2
    return r_s, max(5.6, min(face - 0.3, r_s - 2.0))


def choose_dig(site, psi_truck, depth=0.75):
    """The heading to dig next: the most soil a drag can take there, less a penalty for swinging away from the truck."""
    rs = np.arange(5.0, 11.2, 0.2)
    best = None
    for psi in np.arange(-0.65, 0.46, 0.05):
        prof = site.profile(psi, rs)
        r_s, r_e = dig_span(prof, rs)
        on = (rs >= r_e) & (rs <= r_s)
        vol = float(np.sum(np.clip(np.minimum(prof - FLOOR, depth), 0, None)[on]) * 0.2 * WIDTH)
        score = min(vol, 3.2) - 0.35 * abs(psi_truck - psi) + RNG.uniform(0, 0.2)
        if best is None or score > best[0]:
            best = (score, float(psi), r_s, r_e, vol)
    return best[1], best[2], best[3]


def plan_pass(site, state, psi_truck, dump_r, k):
    """Segments for one pass, starting from `state` = (psi, wr, wz, a3), and the dig heading."""
    psi_d, r_s, r_e = choose_dig(site, psi_truck)
    rs = np.linspace(r_s, r_e, 24)
    prof = site.profile(psi_d, rs)
    depth = 0.75
    path = [(r, max(FLOOR, h - depth)) for r, h in zip(rs, prof)]
    start_w = wrist_of(r_s + 0.3, float(prof[0]) + 0.5, DIG0)
    pen_a = DIG0 - 0.17
    pen_w = wrist_of(path[0][0], path[0][1], pen_a)

    def ret(st):
        psi0, wr0, wz0, a30 = st

        def f(s):
            m = minjerk(s)
            zs = minjerk(max(0.0, (s - 0.35) / 0.65))
            return lerp(psi0, psi_d, m), lerp(wr0, start_w[0], m), lerp(wz0, start_w[1], zs), lerp(a30, DIG0, m)

        return f

    def pen(st):
        psi0, wr0, wz0, a30 = st
        return lambda s: (psi_d, lerp(wr0, pen_w[0], minjerk(s)), lerp(wz0, pen_w[1], minjerk(s)), lerp(a30, pen_a, minjerk(s)))

    def drag(s):
        x = s * (len(path) - 1)
        i = min(int(x), len(path) - 2)
        u = x - i
        a3 = lerp(pen_a, DIG1, s)
        w = wrist_of(lerp(path[i][0], path[i + 1][0], u), lerp(path[i][1], path[i + 1][1], u), a3)
        return psi_d, w[0], w[1], a3

    def curl(st):
        psi0, wr0, wz0, a30 = st
        return lambda s: (psi0, lerp(wr0, wr0 + 0.3, minjerk(s)), lerp(wz0, wz0 + 1.8, minjerk(s)), lerp(a30, CARRY, minjerk(min(1.0, s * 1.25))))

    carry_w = (dump_r, BODY_TOP + 2.1)

    def swing(st):
        psi0, wr0, wz0, a30 = st

        def f(s):
            m = minjerk(s)
            zs = minjerk(min(1.0, s / 0.45))
            return lerp(psi0, psi_truck, m), lerp(wr0, carry_w[0], m), lerp(wz0, carry_w[1], zs), lerp(a30, CARRY, m)

        return f

    def dump(st):
        psi0, wr0, wz0, a30 = st
        return lambda s: (psi0, wr0, wz0 + 0.2 * minjerk(s), lerp(a30, OPEN, minjerk(s)))

    segs = [
        Seg("return", 1.6 + 1.9 * abs(psi_d - state[0]), None, k, ret),
        Seg("dig", 1.1, None, k, pen),
        Seg("dig", (r_s - r_e) / 0.85, drag, k, name="drag"),
        Seg("dig", 1.3, None, k, curl),
        Seg("swing", 1.8 + 2.0 * abs(psi_truck - psi_d), None, k, swing),
        Seg("dump", 1.9, None, k, dump),
    ]
    return segs, (psi_truck, carry_w[0], carry_w[1] + 0.2, OPEN), psi_d


def hold_seg(state, dur, phase, k=-1):
    psi, wr, wz, a3 = state
    return Seg(phase, dur, lambda s: (psi, wr, wz, a3), k)


def move_seg(a, b, dur, phase, k=-1):
    def f(s):
        m = minjerk(s)
        return tuple(lerp(x, y, m) for x, y in zip(a, b))

    return Seg(phase, dur, f, k)


def main():
    model = mujoco.MjModel.from_xml_string(XML)
    data = mujoco.MjData(model)
    site = Site()
    tip_site = model.site("tip").id
    load_site = model.site("load").id
    bucket_body = model.body("bucket").id
    dt = model.opt.timestep
    per_frame = round(0.1 / dt)
    ctrl_every = 2

    carry_home = (0.0, 6.2, 4.6, CARRY)
    q0 = ik(*carry_home)
    for j, v in enumerate(q0):
        data.qpos[j] = v
        data.ctrl[j] = v
    mujoco.mj_forward(model, data)

    state = carry_home
    last_target = carry_home
    fill = 0.0
    target_fill = RATED
    episodes = []
    n_trucks = 10
    for ei in range(n_trucks):
        tram_from = BASE[0]
        rv = site.reachable_volume()
        if ei and rv < 30:
            BASE[0] += 3.0
        tram_to = BASE[0]
        ox = BASE[0]
        pad = [site.at(ox + dx, dy) for dx in (-2.0, 0.0, 2.0) for dy in (-1.4, 1.4)]
        oz_from, BASE[1] = BASE[1], float(np.median(pad))
        oz_to = BASE[1]
        # the truck faces -x: it comes in past the front of the excavator and leaves behind it
        sx, sy = ox - 2.4 + RNG.uniform(-1.0, 1.0), 7.3 + RNG.uniform(-0.3, 0.5)
        if ei == 4:
            sx, sy = ox - 6.0, 8.3
        late = ei == 6
        arrive_delay = 48.0 if late else RNG.uniform(2.0, 7.0)
        arrive = 11.0
        tram_t = 9.0 if tram_to != tram_from else 0.0
        if tram_t:
            arrive_delay = max(arrive_delay, tram_t + 1.0 - arrive + 4.0)
        truck = {"id": f"ADT-{ei + 1:02d}", "spot": [sx, sy], "yaw": round(math.pi, 4), "late": late, "base": [round(tram_to, 2), round(oz_to, 3)], "tram": tram_t > 0}

        def base_at(tt):
            if not tram_t:
                return tram_to, oz_to
            m = minjerk((tt - 1.0) / tram_t)
            return lerp(tram_from, tram_to, m), lerp(oz_from, oz_to, m)
        events, passes, dumps, frames, cuts = [], [], [], [], []
        payload = 0.0
        t = 0.0
        site.changed.clear()

        def truck_x(tt, t_leave):
            if tt < arrive_delay:
                return sx + 34.0
            if tt < arrive_delay + arrive:
                return sx + 34.0 - 34.0 * minjerk((tt - arrive_delay) / arrive)
            if t_leave is None or tt < t_leave:
                return sx
            return sx - 30.0 * minjerk((tt - t_leave) / 10.0)

        queue = [hold_seg(state, arrive_delay + arrive, "wait")]
        if tram_t:
            queue = [hold_seg(state, tram_t + 2.0, "tram"), hold_seg(state, arrive_delay + arrive - tram_t - 2.0, "wait")]
            events.append({"t": 1.0, "kind": "tram", "pass": -1, "v": round(tram_to - tram_from, 2)})
        k = 0
        t_leave = None
        seg_i, seg_t = 0, 0.0
        step = 0
        cur_pass = None
        spill_total = 0.0
        relief_on = {j: 0.0 for j in JOINTS}
        relief_logged = set()
        done = False
        prev_psi = state[0]
        prev_dpsi = 0.0
        while not done:
            if seg_i >= len(queue):
                if t_leave is None:
                    last_pass = payload + RATED * LOOSE_T * 0.95 > TRUCK_RATED * 1.04
                    if payload >= TRUCK_RATED * 0.97 or (k > 0 and last_pass) or k >= 11:
                        t_leave = t
                        rated = payload / TRUCK_RATED
                        kind = "overload" if rated > 1.05 else "underload" if rated < 0.92 else "loaded"
                        events.append({"t": round(t, 2), "kind": kind, "pass": k - 1, "v": round(payload, 1)})
                        psi_d, r_s, _ = choose_dig(site, state[0])
                        back = (psi_d, *wrist_of(r_s + 0.3, site.profile(psi_d, [r_s])[0] + 0.6, DIG0), DIG0)
                        queue.append(move_seg(state, back, 1.6 + 1.9 * abs(psi_d - state[0]), "return"))
                        queue.append(hold_seg(back, 8.0, "wait"))
                        state = back
                        continue
                    bx = sx - BODY[0] - 0.6 - (0.25, 0.75, 0.5, 0.15, 0.85, 0.4, 0.6, 0.3)[k % 8] * (BODY[1] - BODY[0] - 1.2)
                    by = sy + RNG.uniform(-0.3, 0.3)
                    psi_t = math.atan2(by, bx - ox)
                    dump_r = math.hypot(bx - ox, by)
                    segs, state, psi_d = plan_pass(site, state, psi_t, dump_r, k)
                    queue.extend(segs)
                    passes.append({"k": k, "t0": round(t, 2), "psi_dig": round(psi_d, 3), "psi_truck": round(psi_t, 3), "swing": round(math.degrees(abs(psi_t - psi_d)), 1), "u": round((sx - bx - BODY[0]) / (BODY[1] - BODY[0]), 3)})
                    cur_pass = passes[-1]
                    target_fill = RATED * RNG.uniform(0.9, 1.1)
                    cur_pass.update({"bank": 0.0, "fill": 0.0, "spill": 0.0, "relief": 0.0, "peak": 0.0, "hard": 0.0})
                    k += 1
                else:
                    done = True
                    break
            seg = queue[seg_i]
            if seg_t == 0.0 and seg.build:
                seg.fn = seg.build(last_target)
            s = seg_t / seg.dur
            if step % ctrl_every == 0:
                psi, wr, wz, a3 = seg.fn(min(1.0, s))
                last_target = (psi, wr, wz, a3)
                q_t = ik(psi, wr, wz, a3)
                data.ctrl[:] = q_t
            # soil
            data.qfrc_applied[:] = 0
            bxz = base_at(t)
            off = np.array([bxz[0], 0.0, bxz[1]])
            tip = data.site_xpos[tip_site] + off
            vel = np.zeros(6)
            mujoco.mj_objectVelocity(model, data, mujoco.mjtObj.mjOBJ_SITE, tip_site, vel, 0)
            v = vel[3:]
            ground = site.at(tip[0], tip[1])
            depth = ground - tip[2]
            hard_now = 0.0
            if depth > 0.0:
                psi_now = data.qpos[0]
                hk = hardness(tip[0], tip[1], tip[2])
                hard_now = hk
                room = (min(HEAPED_MAX, target_fill) - fill) / SWELL
                if seg.phase == "dig" and room > 1e-4:
                    removed = site.cut(tip, psi_now, tip[2], room)
                    fill += removed * SWELL
                    if cur_pass is not None:
                        cur_pass["bank"] += removed
                        if hk > 1:
                            cur_pass["hard"] += removed
                kN = 70e3 * hk * (1.0 if room > 1e-4 else 0.35)
                sp = np.linalg.norm(v)
                d_eff = min(depth, 1.2)
                F = np.zeros(3)
                if sp > 1e-3:
                    F -= v / sp * kN * d_eff * WIDTH
                F[2] += 0.35 * kN * d_eff * WIDTH
                mujoco.mj_applyFT(model, data, F, np.zeros(3), tip - off, bucket_body, data.qfrc_applied)
            if fill > 0:
                W = np.array([0.0, 0.0, -fill * LOOSE_T * 1000 * 9.81])
                mujoco.mj_applyFT(model, data, W, np.zeros(3), data.site_xpos[load_site], bucket_body, data.qfrc_applied)
            # spill on hard swings of a heaped bucket
            dpsi = (data.qpos[0] - prev_psi) / dt
            acc = (dpsi - prev_dpsi) / dt
            prev_psi, prev_dpsi = data.qpos[0], dpsi
            if seg.phase == "swing" and fill > RATED * 1.04 and abs(acc) > 0.25:
                sv = min(fill - RATED, (abs(acc) - 0.25) * 0.3 * dt * fill)
                if sv > 0:
                    fill -= sv
                    spill_total += sv
                    if cur_pass is not None:
                        cur_pass["spill"] += sv
                    site.drop(tip[0], tip[1], sv / SWELL)
            # dump
            if seg.phase == "dump" and fill > 0:
                a3_now = data.qpos[1] + data.qpos[2] + data.qpos[3]
                if a3_now > math.radians(-160):
                    out = min(fill, fill * 2.6 * dt + 0.6 * dt)
                    fill -= out
                    lx, ly = sx - tip[0], sy - tip[1]
                    if BODY[0] <= lx <= BODY[1] and abs(ly) <= BODY[2]:
                        payload += out * LOOSE_T
                        if dumps and dumps[-1]["pass"] == cur_pass["k"]:
                            dumps[-1]["v"] += out
                        else:
                            dumps.append({"t": round(t, 2), "pass": cur_pass["k"], "u": round((lx - BODY[0]) / (BODY[1] - BODY[0]), 3), "w": round(ly / BODY[2], 3), "v": out})
                    else:
                        site.drop(tip[0], tip[1], out / SWELL)
            mujoco.mj_step(model, data)
            # pressures and relief
            tau = data.actuator_force.copy()
            bars = [abs(tau[i + 1]) / (CYL[n][0] * CYL[n][1]) / 1e5 for i, n in enumerate(["boom", "stick", "bucket"])]
            for i, n in enumerate(["boom", "stick", "bucket"]):
                if bars[i] > RELIEF_BAR * 0.97:
                    relief_on[n] += dt
                    if cur_pass is not None:
                        cur_pass["relief"] += dt
                    key = (cur_pass["k"] if cur_pass else -1, n)
                    if relief_on[n] > 0.3 and key not in relief_logged:
                        relief_logged.add(key)
                        events.append({"t": round(t, 2), "kind": "relief", "pass": key[0], "joint": n, "phase": seg.phase, "hard": hard_now > 1})
                else:
                    relief_on[n] = 0.0
            if cur_pass is not None:
                cur_pass["peak"] = max(cur_pass["peak"], max(bars))
            if seg.phase == "swing" and cur_pass is not None and "fill" in cur_pass and cur_pass["fill"] == 0.0:
                cur_pass["fill"] = round(fill, 3)
            if step % per_frame == 0:
                frames.append({
                    "t": t, "phase": seg.phase, "pass": seg.k,
                    "q": data.qpos[:4].tolist(), "cmd": data.ctrl[:4].tolist(), "tau": (tau / 1000).tolist(), "bar": bars,
                    "tip": tip.tolist(), "fill": fill, "payload": payload, "truck": truck_x(t, t_leave), "base": list(bxz),
                })
                if site.changed:
                    fi = len(frames) - 1
                    for c, h in site.changed.items():
                        cuts.append([fi, c, round(h * 100)])
                    site.changed.clear()
            step += 1
            t += dt
            seg_t += dt
            if seg.name == "drag" and fill >= target_fill - 0.02:
                seg_t = seg.dur
            if seg_t >= seg.dur:
                if seg.phase == "dump" and cur_pass is not None:
                    cur_pass["t_end"] = round(t, 2)
                    if cur_pass["spill"] > 0.05:
                        events.append({"t": round(t - 2.0, 2), "kind": "spill", "pass": cur_pass["k"], "v": round(cur_pass["spill"], 2)})
                seg_i += 1
                seg_t = 0.0
            if t_leave is not None and t > t_leave + 12.0:
                done = True
        for p in passes:
            p["bank"] = round(p["bank"], 3)
            p["spill"] = round(p["spill"], 3)
            p["relief"] = round(p["relief"], 2)
            p["peak"] = round(p["peak"], 1)
            p["hard"] = round(p["hard"], 3)
            p["cycle"] = round(p.get("t_end", t) - p["t0"], 2)
        for dmp in dumps:
            dmp["v"] = round(dmp["v"], 3)
        if late:
            events.append({"t": 0.0, "kind": "late", "pass": -1, "v": round(arrive_delay, 1)})
        events.sort(key=lambda e: e["t"])
        episodes.append({**truck, "arrive": round(arrive_delay + arrive, 2), "leave": round(t_leave, 2), "payload": round(payload, 2), "passes": passes, "dumps": dumps, "events": events, "frames": pack(frames), "cuts": cuts})
        print(f"{truck['id']}: {len(passes)} passes, {payload:.1f} t, {t:.0f} s, {len(cuts)} cell changes, events {[e['kind'] for e in events]}")

    doc = {
        "mujoco": mujoco.__version__,
        "machine": {"model": "CAT 352", "L": [L1, L2, L3], "pin": [PIN_R, PIN_Z], "width": WIDTH, "rated": RATED, "relief": RELIEF_BAR, "tau_max": {k: round(v / 1000) for k, v in TAU_MAX.items()}, "kp": list(KP.values()), "kd": list(KD.values())},
        "truck": {"model": "John Deere 460E", "rated": TRUCK_RATED, "body": BODY, "top": BODY_TOP},
        "rock": ROCK,
        "terrain": {"x0": X0, "y0": Y0, "cell": CELL, "nx": NX, "ny": NY, "h": delta(np.round(site.H0 * 100).astype(int).ravel().tolist())},
        "dt": 0.1,
        "trucks": episodes,
    }
    OUT.write_text(json.dumps(doc, separators=(",", ":")))
    print(f"wrote {OUT} ({OUT.stat().st_size / 1e6:.2f} MB)")


def delta(xs):
    out, prev = [], 0
    for x in xs:
        out.append(x - prev)
        prev = x
    return out


SCALES = {"t": 100, "q": 1e4, "cmd": 1e4, "tau": 1, "bar": 1, "tip": 1000, "fill": 1000, "payload": 100, "truck": 100, "base": 1000}


def pack(frames):
    """Frames as delta-encoded integer columns, with the phase and pass as runs."""
    n = len(frames)
    cols = {}
    for k, s in SCALES.items():
        rows = [f[k] if isinstance(f[k], list) else [f[k]] for f in frames]
        w = len(rows[0])
        d = []
        for j in range(w):
            d.extend(delta([round(r[j] * s) for r in rows]))
        cols[k] = {"s": s, "w": w, "d": d}
    runs = []
    for i, f in enumerate(frames):
        if not runs or runs[-1][1] != f["phase"] or runs[-1][2] != f["pass"]:
            runs.append([i, f["phase"], f["pass"]])
    return {"n": n, "cols": cols, "runs": runs}


if __name__ == "__main__":
    main()
