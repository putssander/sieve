# Run: python -m venv v && v/bin/pip install asreview==3.1 && v/bin/python tools/asreview-reference.py > tests/fixtures/asreview31-scores.json
# Small, synthetic reference set for tests/prioritise.test.mjs: ASReview 3.1 decision scores for ELAS u4, u5 and h5.
import json, numpy as np, pandas as pd
from scipy import sparse
from sklearn.preprocessing import normalize
from sklearn.feature_extraction.text import TfidfVectorizer
from asreview.models.models import get_ai_config
from asreview.learner import ActiveLearningCycle
from asreview.models.classifiers import SVM
from asreview.models.balancers import Balanced
topics = ["machine learning for screening of abstracts in systematic reviews", "active learning reduces screening workload", "large language models judge eligibility criteria",
  "knee osteoarthritis injection trial", "obesity treatment in children", "aluminium cluster chemistry", "heart failure nurse-led care", "sleep apnoea devices adherence"]
rng = np.random.default_rng(3)
recs, y_true = [], []
for i in range(48):
    t = int(rng.integers(len(topics))); extra = " ".join(rng.choice(["study", "patients", "model", "review", "trial", "outcome", "data", "risk", "care", "effect"], 6))
    recs.append({"title": f"{topics[t]} {i}", "abstract": f"{extra} {topics[(t + 1) % len(topics)]}"}); y_true.append(1 if t < 3 else 0)
y_true = np.array(y_true); lab = [i for i in range(48) if i % 3 == 0]; y = y_true[lab]
E = normalize(rng.normal(size=(48, 8)).astype(np.float32))
df = pd.DataFrame({"title": [r["title"] for r in recs], "abstract": [r["abstract"] for r in recs]})
out = {"source": "asreview 3.1, scikit-learn 1.9.1 (tools/asreview-reference.py)", "records": recs, "labelled": lab, "y": y.tolist(), "emb": E.round(6).tolist(), "scores": {}}
for name in ["elas_u4", "elas_u5"]:
    cyc = ActiveLearningCycle.from_meta(get_ai_config(name)["value"]); X = cyc.transform(df); cyc.classifier.set_params(random_state=0); cyc.fit(X[lab], y)
    out["scores"][name] = [round(v, 6) for v in cyc.classifier.decision_function(X).tolist()]
texts = [f"{r['title']} {r['abstract']}" for r in recs]
T = TfidfVectorizer(ngram_range=(1, 2), min_df=1, max_df=0.962, sublinear_tf=True).fit_transform(texts)
Xh = sparse.hstack([T, sparse.csr_matrix(0.747 * normalize(E))]).tocsr()
svm = SVM(loss="squared_hinge", C=0.0129, max_iter=5000, random_state=0).fit(Xh[lab], y, sample_weight=Balanced(ratio=4.578).compute_sample_weight(y))
out["scores"]["elas_h5"] = [round(v, 6) for v in svm.decision_function(Xh).tolist()]
print(json.dumps(out))
