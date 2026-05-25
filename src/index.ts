/**
 * Angular Clean - Detect unused Angular code
 * Public API for programmatic usage
 */

// Export main analyzer
export { UsageAnalyzer } from './analyzer/usage-analyzer.js';

// Export reporters
export { ConsoleReporter } from './reporter/console-reporter.js';

// Export utilities
export { FileScanner } from './scanner/file-scanner.js';
export { TypeScriptParser } from './parser/typescript-parser.js';
export { TemplateParser } from './parser/template-parser.js';

// Export types
export type {
  AngularArtifact,
  AngularArtifactType,
  Usage,
  ParsedFile,
  AnalysisResult,
  AnalysisReport,
  ScanOptions,
  AnalyzeOptions,
} from './types.js';

// Main analysis function
export async function analyzeAngularProject(options: {
  path: string;
  detailed?: boolean;
  excludePatterns?: string[];
}) {
  const { UsageAnalyzer } = await import('./analyzer/usage-analyzer.js');
  const analyzer = new UsageAnalyzer(options);
  return analyzer.analyze();
}
