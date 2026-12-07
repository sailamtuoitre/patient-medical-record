"""Sinh log truy cập GIẢ LẬP (không dùng dữ liệu thật).
Bất thường chèn vào: A. quét nhiều hồ sơ lúc 3h sáng, B. spam 1 hồ sơ,
C. ví hợp lệ truy cập đêm nhiều ngày."""
import numpy as np
import pandas as pd

rng = np.random.default_rng(42)
START = pd.Timestamp("2026-11-01")
DAYS = 14
DOCTORS = [f"0xDOC{i:02d}" for i in range(10)]
HOSPITALS = [f"0xHOS{i:02d}" for i in range(3)]
N_RECORDS = 200
rows = []


def add(ts, wallet, role, record, action, decision, flag=0):
    rows.append((ts, wallet, role, f"R{record:04d}", action, decision, flag))


# Hành vi bình thường: mỗi ví có nhóm hồ sơ quen thuộc
assigned = {w: rng.choice(N_RECORDS, size=8, replace=False) for w in DOCTORS + HOSPITALS}
for day in range(DAYS):
    for wallet in DOCTORS + HOSPITALS:
        role = "doctor" if wallet in DOCTORS else "hospital"
        for hour in range(8, 17):
            if rng.random() < 0.55:
                for _ in range(rng.integers(1, 4)):
                    ts = START + pd.Timedelta(days=day, hours=hour,
                                              minutes=int(rng.integers(0, 60)),
                                              seconds=int(rng.integers(0, 60)))
                    if rng.random() < 0.92:
                        rec, decision = rng.choice(assigned[wallet]), "ALLOWED"
                    else:
                        rec, decision = rng.integers(0, N_RECORDS), "DENIED"
                    add(ts, wallet, role, rec, "REQUEST", decision)

# A: quét nhiều hồ sơ lúc 3h sáng
t0 = START + pd.Timedelta(days=9, hours=3)
for i in range(40):
    add(t0 + pd.Timedelta(seconds=int(i * 45)), "0xATTACKER1", "doctor",
        rng.integers(0, N_RECORDS), "REQUEST",
        "DENIED" if rng.random() < 0.9 else "ALLOWED", 1)

# B: spam một hồ sơ
t0 = START + pd.Timedelta(days=11, hours=14, minutes=5)
for i in range(60):
    add(t0 + pd.Timedelta(seconds=int(i * 5)), "0xSPAMMER1", "hospital", 17,
        "REQUEST", "DENIED", 1)

# C: ví hợp lệ truy cập đêm nhiều ngày
for day in (5, 6, 7):
    for k in range(12):
        ts = START + pd.Timedelta(days=day, hours=2, minutes=int(k * 4))
        add(ts, DOCTORS[3], "doctor", rng.integers(0, N_RECORDS), "REQUEST",
            "DENIED" if rng.random() < 0.7 else "ALLOWED", 1)

df = pd.DataFrame(rows, columns=["timestamp", "wallet", "role", "record_id",
                                 "action", "decision", "injected_anomaly"])
df = df.sort_values("timestamp").reset_index(drop=True)
df.to_csv("access_log.csv", index=False)
print(f"Đã tạo access_log.csv: {len(df)} dòng, {int(df.injected_anomaly.sum())} dòng bất thường.")
