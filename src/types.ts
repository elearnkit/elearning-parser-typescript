/** One validation finding with its severity and package-relative source. */
export interface Diagnostic {
  /** Stable diagnostic identifier for programmatic checks. */
  code: string;
  /** Whether the finding is an error or a warning. */
  severity: 'ERROR' | 'WARNING';
  /** Package-relative source filename, independent of the input adapter. */
  location: string;
}

/** Validation findings, available as structured records and lists of codes. */
export interface Diagnostics {
  /** Findings with severity and file location. */
  diagnostics: Diagnostic[];
  /** Error codes in sorted order. */
  errors: string[];
  /** Warning codes in sorted order. */
  warnings: string[];
}

/** Failure to identify or read a package. Check error before accessing metadata. */
export interface ParseFailure extends Diagnostics {
  /** Stage at which processing stopped. */
  error: 'DETECTION' | 'PARSE';
}

/** Prerequisite expression and optional units for an AICC course unit. */
export interface AiccPrerequisite {
  /** Unit governed by the prerequisite expression. */
  unitId: string;
  /** Expression tokens in reverse Polish notation. */
  postfix: string[];
  /** Optional units in the expression. */
  optional: string[];
}

/** SCORM 2004 progress settings used to determine completion. */
export interface CompletionThreshold {
  /** Whether progress determines completion. */
  completedByMeasure: boolean;
  /** Minimum progress required for completion. */
  minProgressMeasure: number;
  /** Weight used when aggregating progress. */
  progressWeight: number;
}

/** SCORM 2004 edition. An empty version string falls back to the second edition. */
export type Scorm2004Edition =
  | 'SCORM_2004'
  | 'SCORM_2004_2ND_EDITION'
  | 'SCORM_2004_3RD_EDITION'
  | 'SCORM_2004_4TH_EDITION';

/** Level of SCORM 2004 sequencing found in the manifest. */
export type SequencingLevel = 'NONE' | 'MINIMAL' | 'MULTI' | 'FULL';

/** cmi5 context properties for a course or assignable unit. */
export type ContextTemplate = Record<string, unknown>;

/** Format-specific fields indexed by module type. */
export interface Formats {
  /** SCORM 1.2 item scores, prerequisites and time-limit actions. */
  SCORM_12: {
    masteryScores: Record<string, number>;
    prerequisites: Record<string, string>;
    timeLimitActions?: Record<string, string>;
  };
  /** SCORM 2004 sequencing, progress and navigation rules. */
  SCORM_2004: {
    completionThresholds: Record<string, CompletionThreshold>;
    sequencingLevel: SequencingLevel;
    primaryObjectives?: Record<string, string>;
    rollupActions?: Record<string, string[]>;
    hiddenNavigation?: Record<string, string[]>;
  };
  /** cmi5 assignable units, move-on rules and context templates. */
  CMI5: {
    unitIds: string[];
    moveOn: Record<string, string>;
    masteryScores: Record<string, number>;
    courseContextTemplate: ContextTemplate | null;
    unitContextTemplates: Record<string, ContextTemplate>;
  };
  /** xAPI activity names, types and launch targets. */
  XAPI: {
    activityIds: string[];
    localizedNames: Record<string, string>;
    activityType: string;
    localizedLaunches?: Record<string, string>;
    extensions?: Record<string, string>;
  };
  /** AICC units and prerequisite expressions. */
  AICC: {
    unitIds: string[];
    prerequisites: AiccPrerequisite[];
  };
}

/** Format identifier returned by package detection. */
export type ModuleType = keyof Formats;

/** Summary fields shared by all package formats. */
export interface CommonMetadata extends Diagnostics {
  /** Package identifier read from course metadata. */
  identifier: string;
  /** Course title for display. */
  title: string;
  /** Course description when supplied. */
  description: string | null;
  /** Launch target selected for this course. */
  launchUrl: string;
  /** Declared version when available. */
  version: string | null;
  /** Course duration in seconds. */
  durationSeconds: number;
  /** Source metadata filename. */
  manifestFile: string;
  /** True for multiple SCORM SCOs or AICC units. cmi5 and xAPI always report false. */
  multipleLaunchableUnits: boolean;
  /** Whether the course uses xAPI. */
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

/** Summary result. Test for the error property to distinguish failures. */
export type ParseResult = ModuleMetadata | ParseFailure;

/** Build structured diagnostics from error and warning codes. */
export function diagnostics(location: string, errors: string[] = [], warnings: string[] = []): Diagnostics {
  return {
    errors: errors.sort(), warnings: warnings.sort(),
    diagnostics: [
      ...errors.map(code => ({ code, severity: 'ERROR' as const, location })),
      ...warnings.map(code => ({ code, severity: 'WARNING' as const, location })),
    ],
  };
}

/** Build a failed result with an optional location and error code. */
export function failure(error: ParseFailure['error'], issue?: [string, string]): ParseFailure {
  return { error, ...(issue ? diagnostics(issue[0], [issue[1]]) : diagnostics('')) };
}
