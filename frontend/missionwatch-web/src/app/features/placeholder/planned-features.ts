import { PlannedFeature } from './placeholder';

export const PLANNED: Record<'intelligence', PlannedFeature> = {
  intelligence: {
    eyebrow: 'Evidence-based analytics',
    title: 'Launch Intelligence',
    summary:
      'Postponement analysis, provider comparisons, data quality indicators and model evaluation.',
    phase: 'Phases 6–7',
    requirement: 'FR-10, FR-11, FR-12',
    icon: 'spark',
    capabilities: [
      'Postponement trends derived from stored schedule snapshots',
      'Data quality and coverage indicators',
      'Model evaluation on chronologically later data, compared against a simple baseline',
      'SHAP explanations that describe what the model does, not what caused a delay',
      'Delay-risk estimates, shown only after the model has passed validation',
    ],
  },
};
