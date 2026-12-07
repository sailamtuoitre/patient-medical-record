"""Phát hiện truy cập bất thường bằng Isolation Forest."""
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler

df = pd.read_csv("access_log.csv", parse_dates=["timestamp"])
df["hour_bucket"] = df["timestamp"].dt.floor("h")
df["is_denied"] = (df["decision"] == "DENIED").astype(int)
df["is_night"] = df["timestamp"].dt.hour.isin(range(0, 6)).astype(int)

feat = df.groupby(["wallet", "hour_bucket"]).agg(
    n_requests=("record_id", "size"),
    n_distinct_records=("record_id", "nunique"),
    denied_ratio=("is_denied", "mean"),
    night_ratio=("is_night", "mean"),
    injected=("injected_anomaly", "max") if "injected_anomaly" in df else ("is_night", "max"),
).reset_index()

X_cols = ["n_requests", "n_distinct_records", "denied_ratio", "night_ratio"]
X = StandardScaler().fit_transform(feat[X_cols])

model = IsolationForest(n_estimators=200, contamination=0.03, random_state=42)
feat["pred"] = model.fit_predict(X)       # -1 = bất thường
feat["score"] = -model.score_samples(X)   # càng cao càng bất thường
flagged = feat[feat["pred"] == -1].sort_values("score", ascending=False)
flagged.to_csv("flagged_anomalies.csv", index=False)

print(f"Tổng số cặp (ví, giờ): {len(feat)} | Bị gắn cờ: {len(flagged)}")
print(flagged[["wallet", "hour_bucket"] + X_cols + ["score"]].head(10).to_string(index=False))

if "injected_anomaly" in df:
    tp = int(((feat["pred"] == -1) & (feat["injected"] == 1)).sum())
    print(f"\nPrecision: {tp / max(len(flagged), 1):.2f} | "
          f"Recall: {tp / max(int(feat['injected'].sum()), 1):.2f}")

plt.figure(figsize=(8, 5))
normal, bad = feat[feat.pred == 1], feat[feat.pred == -1]
plt.scatter(normal.n_requests, normal.denied_ratio, s=15, label="Bình thường", alpha=0.5)
plt.scatter(bad.n_requests, bad.denied_ratio, s=40, c="red", label="Bất thường")
plt.xlabel("Số yêu cầu / giờ"); plt.ylabel("Tỉ lệ bị từ chối"); plt.legend()
plt.title("Phát hiện truy cập bất thường (Isolation Forest)")
plt.tight_layout(); plt.savefig("anomaly_chart.png", dpi=150)
