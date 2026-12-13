// One fracture-type list everywhere: the app's contract must match contracts/fracture_classes.json,
// which the training code and the database checks also use. Nothing here touches the network.
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  ContractError,
  FRACTURE_TYPES,
  FRACTURE_TYPE_LABELS,
  SCAN_MODE_CHOICES,
  fractureTypeText,
  parseAnalyzeResponse,
  runsBoneAge,
  runsFracture,
  runsFusion,
  toAnalysisMode,
} from '@/app_logic/contract';

const shared = JSON.parse(
  readFileSync(resolve(__dirname, '../../contracts/fracture_classes.json'), 'utf8'),
) as { classes: string[]; labels: Record<string, string> };

const base = {
  scan_id: 's1',
  status: 'completed',
  fracture_detected: true,
  confidence: 0.87,
  detections: [{ label: 'Fracture', confidence: 0.87, box_normalized: [0.41, 0.52, 0.58, 0.66] }],
  bone_age_months: 97.4,
  bone_age_formatted: '8y 1m',
  chronological_age_formatted: '8y 4m',
  grad_cam_path: null,
  clinical_disclaimer: 'AI-assisted finding. Decision support only, not a diagnosis.',
};

describe('fracture class list', () => {
  it('matches the shared list exactly (same names, same order)', () => {
    expect([...FRACTURE_TYPES]).toEqual(shared.classes);
  });

  it('has a display label for every class and no extra labels', () => {
    expect(Object.keys(FRACTURE_TYPE_LABELS).sort()).toEqual([...shared.classes].sort());
    for (const c of shared.classes) expect(FRACTURE_TYPE_LABELS[c as keyof typeof FRACTURE_TYPE_LABELS]).toBe(shared.labels[c]);
  });
});

describe.each(['physeal', 'metaphyseal', 'shaft'])('contract accepts fracture class %s', (cls) => {
  it('parses the class from the server response', () => {
    const parsed = parseAnalyzeResponse({ ...base, fracture_type: cls }, 's1');
    expect(parsed.fracture_type).toBe(cls);
  });
});

describe('contract rejects old and unknown class names', () => {
  it.each(['Growth-Plate', 'Shaft', 'growth_plate', 'Buckle'])('rejects %s', (bad) => {
    expect(() => parseAnalyzeResponse({ ...base, fracture_type: bad }, 's1')).toThrow(ContractError);
  });
});

describe('fractureTypeText', () => {
  it('names the type and labels it as an AI estimate', () => {
    expect(fractureTypeText('shaft', true)).toContain('Shaft (diaphyseal)');
    expect(fractureTypeText('physeal', true)).toMatch(/AI estimate/);
  });
  it('says so when no type is available for a fracture', () => {
    expect(fractureTypeText(null, true)).toBe('Fracture type: not available for this scan.');
  });
  it('says nothing when there is no fracture or no fracture check', () => {
    expect(fractureTypeText('shaft', false)).toBeNull();
    expect(fractureTypeText(null, null)).toBeNull();
  });
});

describe('Fusion AI scan mode', () => {
  it('is offered on New scan as the third choice, after fracture and bone age', () => {
    expect([...SCAN_MODE_CHOICES]).toEqual(['fracture', 'bone_age', 'fusion']);
  });
  it('runs the fracture type step only in fusion mode, and needs bone age', () => {
    expect(runsFusion('fusion')).toBe(true);
    expect(runsFusion('both')).toBe(false);
    expect(runsFracture('fusion') && runsBoneAge('fusion')).toBe(true);
  });
  it('stored fusion scans are read back as fusion', () => {
    expect(toAnalysisMode('fusion')).toBe('fusion');
  });
});
