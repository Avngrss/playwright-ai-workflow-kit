/**
 * Kept for older tests only: the report now reads a test's Severity from its plan scenario (report-tree.ts),
 * so a new test declares none. An older `annotation: severity.critical` still wins while it is there.
 */
export const severity = {
  critical: { type: "severity", description: "critical" },
  major: { type: "severity", description: "major" },
  minor: { type: "severity", description: "minor" },
} as const;
