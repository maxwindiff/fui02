"""Simulate pick-and-place episodes of a 5-DOF arm in MuJoCo and record what a scenario viewer shows.

The arm moves between waypoints with analytic inverse kinematics and minimum-jerk joint trajectories, and position
actuators track them. Each episode randomizes the box poses, the box friction and mass, so that some grasps slip
and some targets fall outside the arm's reach. Nothing about the outcome is scripted: success means the box ended
in the bin.

Per frame (50 Hz): body poses, joint positions, velocities and actuator torques, the tool point and its target,
the gripper opening, contacts with their normal forces, and the phase. Per episode: parameters, events and the
outcome. Writes ../ax/public/data/sim.json, with the frames packed into columns by `pack`.
"""

import json
import math
from pathlib import Path

import mujoco
import numpy as np

OUT = Path(__file__).parent.parent / "ax" / "public" / "data" / "sim.json"
L1, L2, WRIST = 0.35, 0.30, 0.08 + 0.075
SHOULDER = np.array([0.0, 0.0, 0.62])

XML = """
<mujoco model="cell">
  <compiler angle="radian"/>
  <option timestep="0.002" integrator="implicitfast" cone="elliptic" impratio="10"/>
  <default>
    <joint damping="1.5" armature="0.02"/>
    <geom friction="1 0.005 0.0001" density="600" condim="4"/>
    <position kp="900" kv="60" forcerange="-120 120"/>
  </default>
  <worldbody>
    <light pos="0 0 3" dir="0 0 -1"/>
    <geom name="floor" type="plane" size="1.5 1.5 0.05" rgba=".2 .2 .2 1"/>
    <body name="table" pos="0.5 0 0.2"><geom type="box" size="0.32 0.55 0.2" rgba=".3 .3 .3 1"/></body>
    <body name="bin" pos="0.42 -0.36 0.4">
      <geom type="box" size="0.09 0.09 0.005" pos="0 0 0.005"/>
      <geom type="box" size="0.09 0.005 0.04" pos="0 0.09 0.04"/>
      <geom type="box" size="0.09 0.005 0.04" pos="0 -0.09 0.04"/>
      <geom type="box" size="0.005 0.09 0.04" pos="0.09 0 0.04"/>
      <geom type="box" size="0.005 0.09 0.04" pos="-0.09 0 0.04"/>
    </body>
    <body name="base" pos="0 0 0.4">
      <geom type="cylinder" size="0.09 0.05" pos="0 0 0.05"/>
      <body name="link1" pos="0 0 0.1">
        <joint name="j1" axis="0 0 1" range="-3.1 3.1"/>
        <geom type="capsule" fromto="0 0 0 0 0 0.12" size="0.055"/>
        <body name="link2" pos="0 0 0.12">
          <joint name="j2" axis="0 1 0" range="-2.2 2.2"/>
          <geom type="capsule" fromto="0 0 0 0.35 0 0" size="0.042"/>
          <body name="link3" pos="0.35 0 0">
            <joint name="j3" axis="0 1 0" range="-2.7 2.7"/>
            <geom type="capsule" fromto="0 0 0 0.3 0 0" size="0.036"/>
            <body name="link4" pos="0.3 0 0">
              <joint name="j4" axis="0 1 0" range="-2.7 2.7"/>
              <geom type="capsule" fromto="0 0 0 0 0 -0.08" size="0.03"/>
              <body name="hand" pos="0 0 -0.08">
                <joint name="j5" axis="0 0 1" range="-3.1 3.1"/>
                <geom type="box" size="0.025 0.065 0.012"/>
                <site name="tcp" pos="0 0 -0.075" size="0.008"/>
                <body name="finger_l" pos="0 0.012 -0.012">
                  <joint name="fl" type="slide" axis="0 1 0" range="0 0.05" damping="8"/>
                  <geom type="box" size="0.012 0.006 0.04" pos="0 0.006 -0.04" friction="1.2 0.01 0.0001" density="2000"/>
                </body>
                <body name="finger_r" pos="0 -0.012 -0.012">
                  <joint name="fr" type="slide" axis="0 -1 0" range="0 0.05" damping="8"/>
                  <geom type="box" size="0.012 0.006 0.04" pos="0 -0.006 -0.04" friction="1.2 0.01 0.0001" density="2000"/>
                </body>
              </body>
            </body>
          </body>
        </body>
      </body>
    </body>
    BOXES
  </worldbody>
  <contact>
    <exclude body1="base" body2="link1"/>
    <exclude body1="link4" body2="finger_l"/>
    <exclude body1="link4" body2="finger_r"/>
    <exclude body1="finger_l" body2="finger_r"/>
  </contact>
  <actuator>
    <position name="a1" joint="j1"/>
    <position name="a2" joint="j2"/>
    <position name="a3" joint="j3"/>
    <position name="a4" joint="j4" kp="500" kv="30"/>
    <position name="a5" joint="j5" kp="200" kv="12"/>
    <position name="gl" joint="fl" kp="300" kv="8" forcerange="-14 14"/>
    <position name="gr" joint="fr" kp="300" kv="8" forcerange="-14 14"/>
  </actuator>
</mujoco>
"""

BOX = '<body name="box{i}" pos="{x} {y} 0.425" euler="0 0 {yaw}"><freejoint/><geom type="box" size="{h} {h} 0.025" mass="{m}" friction="{mu} 0.005 0.0001" rgba="{c}"/></body>'


def ik(p, yaw):
    """Joint targets that put the tool point at p with the gripper pointing down, or None outside the reach."""
    w = p + np.array([0, 0, WRIST])
    j1 = math.atan2(w[1], w[0])
    r = math.hypot(w[0], w[1])
    h = w[2] - SHOULDER[2]
    c = (r * r + h * h - L1 * L1 - L2 * L2) / (2 * L1 * L2)
    if abs(c) > 0.995:
        return None
    b = -math.acos(c)
    a1 = math.atan2(h, r) - math.atan2(L2 * math.sin(b), L1 + L2 * math.cos(b))
    j2, j3 = -a1, -b
    j5 = (yaw - j1 + math.pi / 4) % (math.pi / 2) - math.pi / 4
    return np.array([j1, j2, j3, -(j2 + j3), j5])


def minjerk(s):
    s = min(1.0, max(0.0, s))
    return s * s * s * (10 - 15 * s + 6 * s * s)


def episode(seed, n_boxes=3):
    rng = np.random.default_rng(seed)
    boxes = []
    colors = ["0.9 0.55 0.2 1", "0.3 0.75 0.9 1", "0.85 0.85 0.4 1", "0.8 0.3 0.3 1"]
    for i in range(n_boxes):
        while True:
            r = rng.uniform(0.34, 0.6) if rng.random() > 0.12 else rng.uniform(0.66, 0.74)
            th = rng.uniform(-0.15, 0.95)
            x, y = r * math.cos(th), r * math.sin(th)
            if x > 0.22 and all(math.hypot(x - b["x"], y - b["y"]) > 0.11 for b in boxes):
                break
        boxes.append(dict(i=i, x=round(x, 3), y=round(y, 3), yaw=round(rng.uniform(-0.8, 0.8), 3), h=round(rng.uniform(0.018, 0.026), 4),
                          m=round(rng.uniform(0.05, 0.4), 3), mu=round(rng.choice([rng.uniform(0.15, 0.3), rng.uniform(0.6, 1.1)], p=[0.3, 0.7]), 3),
                          c=colors[i]))
    model = mujoco.MjModel.from_xml_string(XML.replace("BOXES", "\n".join(BOX.format(**b) for b in boxes)))
    data = mujoco.MjData(model)
    home = np.array([0.0, -0.6, 1.5, -0.9, 0.0])
    data.qpos[:5] = home
    data.ctrl[:5] = home
    data.ctrl[5:7] = 0.045
    data.qpos[5:7] = 0.045
    mujoco.mj_forward(model, data)

    bid = {mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_BODY, i): i for i in range(model.nbody)}
    tcp = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_SITE, "tcp")
    bin_c = np.array([0.42, -0.36, 0.40])

    plan = []
    q = home.copy()
    for b in boxes:
        bpos = np.array([b["x"], b["y"], 0.425])
        above = ik(bpos + [0, 0, 0.14], b["yaw"])
        grasp = ik(bpos + [0, 0, 0.004], b["yaw"])
        slot = bin_c + [[-0.04, -0.04, 0], [0.04, 0.04, 0], [-0.04, 0.04, 0], [0.04, -0.04, 0]][b["i"]] + [*rng.normal(0, 0.008, 2), 0]
        drop_above = ik(slot + [0, 0, 0.22], 0.0)
        drop = ik(slot + [0, 0, 0.12], 0.0)
        if above is None or grasp is None:
            plan.append(("skip", b["i"], None, 0.4, None))
            continue
        plan += [
            ("approach", b["i"], above, 1.3, 0.045), ("descend", b["i"], grasp, 0.8, 0.045),
            ("grasp", b["i"], grasp, 0.6, -0.04), ("lift", b["i"], above, 0.8, -0.04),
            ("transfer", b["i"], drop_above, 1.4, -0.04), ("lower", b["i"], drop, 0.6, -0.04),
            ("release", b["i"], drop, 0.5, 0.045), ("retreat", b["i"], drop_above, 0.6, 0.045),
        ]
    plan.append(("home", None, home, 1.2, 0.045))

    frames, events = [], []
    dt = model.opt.timestep
    every = int(round(0.02 / dt))
    step = 0
    held = {}
    for phase, box, target, dur, grip in plan:
        t0 = data.time
        events.append({"t": round(t0, 3), "kind": "phase", "phase": phase, "box": box})
        if phase == "skip":
            events.append({"t": round(t0, 3), "kind": "unreachable", "box": box})
        q0 = data.ctrl[:5].copy()
        g0 = data.ctrl[5]
        goal = target if target is not None else q0
        if target is not None:
            goal = goal.copy()
            goal[4] = q0[4] + ((goal[4] - q0[4] + math.pi) % (2 * math.pi) - math.pi)
        n = int(dur / dt)
        for k in range(n):
            s = minjerk((k + 1) / n)
            data.ctrl[:5] = q0 + (goal - q0) * s
            g = grip if grip is not None else g0
            data.ctrl[5:7] = g0 + (g - g0) * minjerk((k + 1) / max(1, int(0.35 / dt)))
            mujoco.mj_step(model, data)
            step += 1
            if step % every == 0:
                frames.append(frame(model, data, bid, tcp, phase, box))
        if phase == "lift" and box is not None:
            z = data.xpos[bid[f"box{box}"]][2]
            ok = z > 0.47
            held[box] = ok
            events.append({"t": round(data.time, 3), "kind": "grasp_ok" if ok else "slip", "box": box, "z": round(float(z), 3)})
        if phase == "transfer" and box is not None and held.get(box):
            z = data.xpos[bid[f"box{box}"]][2]
            if z < 0.47:
                events.append({"t": round(data.time, 3), "kind": "drop", "box": box, "z": round(float(z), 3)})

    outcome = []
    for b in boxes:
        p = data.xpos[bid[f"box{b['i']}"]]
        inside = abs(p[0] - bin_c[0]) < 0.085 and abs(p[1] - bin_c[1]) < 0.085 and p[2] < 0.5
        outcome.append({"box": b["i"], "in_bin": bool(inside), "pos": [round(float(v), 3) for v in p]})

    geoms = []
    for gi in range(model.ngeom):
        geoms.append({"body": mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_BODY, model.geom_bodyid[gi]),
                      "type": ["plane", "hfield", "sphere", "capsule", "ellipsoid", "cylinder", "box"][model.geom_type[gi]],
                      "size": [round(float(v), 4) for v in model.geom_size[gi]],
                      "pos": [round(float(v), 4) for v in model.geom_pos[gi]],
                      "quat": [round(float(v), 4) for v in model.geom_quat[gi]],
                      "rgba": [round(float(v), 3) for v in model.geom_rgba[gi]]})
    return {
        "seed": seed, "boxes": boxes, "events": events, "outcome": outcome, "geoms": geoms,
        "bodies": [mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_BODY, i) for i in range(model.nbody)],
        "static": [[round(float(v), 3) for v in (*data.xpos[i], *data.xquat[i])] for i in range(4)],
        "joints": ["j1", "j2", "j3", "j4", "j5", "fl", "fr"],
        "ranges": [[round(float(v), 3) for v in model.jnt_range[i]] for i in range(7)],
        "dt": 0.02, "frames": pack(frames, [mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_BODY, i) for i in range(model.nbody)]),
    }


def frame(model, data, bid, tcp, phase, box):
    pairs = {}
    f6 = np.zeros(6)
    for i in range(data.ncon):
        c = data.contact[i]
        b1 = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_BODY, model.geom_bodyid[c.geom1])
        b2 = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_BODY, model.geom_bodyid[c.geom2])
        mujoco.mj_contactForce(model, data, i, f6)
        a = pairs.setdefault((b1, b2), [0, 0.0, np.zeros(3)])
        a[0] += 1
        a[1] += float(f6[0])
        a[2] += c.pos
    contacts = [[b1, b2, n, round(fz, 2), [round(float(v), 3) for v in p / n]] for (b1, b2), (n, fz, p) in pairs.items()]
    return {
        "t": round(data.time, 2), "phase": phase, "box": box,
        "pose": [[round(float(v), 3) for v in (*data.xpos[i], *data.xquat[i])] for i in range(4, model.nbody)],
        "q": [round(float(v), 4) for v in data.qpos[:7]],
        "qd": [round(float(v), 3) for v in data.qvel[:7]],
        "tau": [round(float(v), 2) for v in data.actuator_force[:7]],
        "cmd": [round(float(v), 4) for v in data.ctrl[:7]],
        "tcp": [round(float(v), 4) for v in data.site_xpos[tcp]],
        "grip": round(float(data.qpos[5] + data.qpos[6]), 4),
        "contacts": contacts,
    }


SCALES = {"t": 100, "pose": 1000, "q": 10000, "qd": 1000, "tau": 100, "cmd": 10000, "tcp": 10000, "grip": 10000}


def pack(frames, bodies):
    """Store an episode's frames as delta-encoded integer columns, about a fifth the size of per-frame objects.

    Each numeric field gets scaled to integers at the precision `frame` rounded it to. The columns are laid out
    channel by channel, and each value is the difference from the same channel in the previous frame, so a joint
    at rest becomes a run of zeros. Phases are stored as runs of `[first frame, phase, box]`. A frame whose
    contacts match the previous frame's stores 0. Otherwise it stores a flat list of
    `[body, body, count, force, x, y, z]` groups, with bodies as indices into the episode's body names.
    The viewer's `unpack` in ax/src/apps/sim.ts reverses this.
    """
    cols = {}
    for k, s in SCALES.items():
        ints = np.rint(np.array([np.ravel(f[k]) for f in frames]) * s).astype(np.int64)
        cols[k] = {"s": s, "w": ints.shape[1], "d": np.diff(ints, axis=0, prepend=0).T.ravel().tolist()}
    runs, contacts = [], []
    for i, f in enumerate(frames):
        if not runs or (runs[-1][1], runs[-1][2]) != (f["phase"], f["box"]):
            runs.append([i, f["phase"], f["box"]])
        same = i and f["contacts"] == frames[i - 1]["contacts"]
        contacts.append(0 if same else [v for b1, b2, n, fz, p in f["contacts"] for v in (bodies.index(b1), bodies.index(b2), n, fz, *p)])
    return {"n": len(frames), "cols": cols, "runs": runs, "contacts": contacts}


def main():
    eps = []
    for seed in range(12):
        e = episode(seed)
        ok = sum(o["in_bin"] for o in e["outcome"])
        kinds = [ev["kind"] for ev in e["events"] if ev["kind"] != "phase"]
        print(f"seed {seed}: {ok}/{len(e['outcome'])} in bin, {e['frames']['n']} frames, {kinds}", flush=True)
        eps.append(e)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"mujoco": mujoco.__version__, "episodes": eps}, separators=(",", ":")))
    print("wrote", OUT, OUT.stat().st_size)


if __name__ == "__main__":
    main()
