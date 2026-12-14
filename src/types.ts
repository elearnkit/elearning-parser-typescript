export interface Diagnostics {
  errors: string[];
  warnings: string[];
}

export interface ParseFailure extends Diagnostics {
  error: 'DETECTION' | 'PARSE';
}

export interface AiccPrerequisite {
  unitId: string;
  postfix: string[];
  optional: string[];
}

export interface CompletionThreshold {
  completedByMeasure: boolean;
  minProgressMeasure: number;
  progressWeight: number;
}

export type Scorm2004Edition =
  | 'SCORM_2004_2ND_EDITION'
  | 'SCORM_2004_3RD_EDITION'
  | 'SCORM_2004_4TH_EDITION';

export type SequencingLevel = 'NONE' | 'MINIMAL' | 'MULTI' | 'FULL';

export type ContextTemplate = Record<string, unknown>;

interface Formats {
  SCORM_12: {
    masteryScores: Record<string, number>;
    prerequisites: Record<string, string>;
  };
  SCORM_2004: {
    completionThresholds: Record<string, CompletionThreshold>;
    sequencingLevel: SequencingLevel;
  };
  CMI5: {
    unitIds: string[];
    moveOn: Record<string, string>;
    masteryScores: Record<string, number>;
    courseContextTemplate: ContextTemplate | null;
    unitContextTemplates: Record<string, ContextTemplate>;
  };
  XAPI: {
    activityIds: string[];
    localizedNames: Record<string, string>;
    activityType: string;
  };
  AICC: {
    unitIds: string[];
    prerequisites: AiccPrerequisite[];
  };
}

export type ModuleType = keyof Formats;

interface CommonMetadata extends Diagnostics {
  identifier: string;
  title: string;
  description: string | null;
  launchUrl: string;
  version: string | null;
  durationSeconds: number;
  manifestFile: string;
  multipleLaunchableUnits: boolean;
  xapiEnabled: boolean;
}

/** Discriminate with moduleType to narrow edition and details together. */
export type ModuleMetadata = {
  [T in ModuleType]: CommonMetadata & {
    moduleType: T;
    edition: T extends 'SCORM_2004' ? Scorm2004Edition : T;
    details: Formats[T];
  };
}[ModuleType];

export type ParseResult = ModuleMetadata | ParseFailure;

export function failure(error: ParseFailure['error'], ...errors: string[]): ParseFailure {
  return { error, errors: errors.sort(), warnings: [] };
}
