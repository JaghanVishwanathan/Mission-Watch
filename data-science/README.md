# data-science

Analysis and machine-learning work, **planned for Phase 6** (see [SRS §7](../docs/SRS.md)).

The input data is already being collected: schedule changes on the [`schedule-data`](https://github.com/JaghanVishwanathan/Mission-Watch/tree/schedule-data) branch, by `.github/workflows/collect-schedule.yml`.

| Folder | Contents |
|---|---|
| `notebooks/` | Exploratory analysis (Jupyter) |
| `src/` | Reproducible pipeline and training code |
| `tests/` | Pipeline and model tests |
| `models/` | Model metadata only — serialized models and datasets are not committed |

Prediction is gated on data sufficiency (§7.8): models are evaluated on chronologically later data and compared against a simple baseline before any public use.
