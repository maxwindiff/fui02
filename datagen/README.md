# datagen

These scripts produce the data behind the AX workbench apps. Each one writes JSON into `../ax/public/data/`.

```sh
python3.14 -m venv .venv && .venv/bin/pip install torch numpy transformers safetensors mujoco
.venv/bin/python train.py && .venv/bin/python pack_train.py   # train.json, trace.json
.venv/bin/python interp.py                                     # interp.json (downloads GPT-2 small)
python3 re/disasm.py                                           # re.json (uses clang, objdump, otool)
.venv/bin/python sim.py                                        # sim.json
```

- **`train.py`** trains a 2.7M-parameter byte-level GPT on the CPython standard library source. Four CPU processes run it with gloo data parallelism. Gradients are all-reduced by hand in 1 MB buckets, so the script can time each phase on each rank. It also captures `torch.profiler` traces of steps 1400 to 1403 on every rank. Two incidents are injected so the apps have something to find:
  - rank 3 sleeps in its data loader for steps 1300 to 1599
  - rank 1 trains on a batch of random bytes at step 2100

  The rest of the run, including the eval stall on rank 0, is what the processes did.
- **`pack_train.py`** turns the per-rank logs into columns and interns the trace slices.
- **`interp.py`** runs GPT-2 small on five prompts. It records attention, the logit lens, direct logit attribution, top MLP neurons and a mean-ablation sweep of all 144 heads. Induction and previous-token scores come from 16 sequences of repeated random tokens.
- **`re/target.c`** is a small license checker with a bytecode VM, an FNV-1a hash and base-36 parsing. `re/disasm.py` compiles it with `-O2 -g` for arm64 and reads it back through the system `objdump`, `nm`, `otool` and `strings`.
- **`sim.py`** builds a CAT 352 excavator arm in MuJoCo and has it load ten John Deere 460E trucks from a bank on a lidar-style heightfield. Each pass is planned in task space and followed through inverse kinematics. In Python, the script cuts the soil under the bucket edge, pushes back on the bucket in proportion to cut depth and hardness, and moves the material into the truck body or spills it. A rock lens in the bank is eight times harder than the soil around it, so passes through it run at relief pressure. When too little bank is left in reach, the excavator trams forward. Two trucks are set up to cause trouble: one is spotted wide and one arrives late. The script stores 10 Hz frames as delta-encoded integer columns and the terrain changes as a list of cell updates, which the Sim app decodes on load. It also stores the joint gains, from which the app rebuilds the P and D torques.

The machine that produced the data has no NVIDIA GPU. The Perf app therefore shows measured CPU times. Its H100 figures come from a roofline model of each op's FLOPs and bytes, and the app labels them as estimates.
