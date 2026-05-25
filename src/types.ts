/**
 * Type definitions for Angular unused code detector
 */

export type AngularArtifactType = 'component' | 'service' | 'pipe' | 'module' | 'directive';

export interface AngularArtifact {
  type: AngularArtifactType;
  name: string;
  filePath: string;
  className: string;
  selector?: string;
  standalone?: boolean;
  exports?: string[];
  declarations?: string[];
  imports?: string[];
  providers?: string[];
  providedIn?: string;
  usages: Usage[];
}

export interface Usage {
  type: 'template' | 'class' | 'module' | 'route' | 'injection';
  filePath: string;
  line?: number;
  context?: string;
}

export interface ParsedFile {
  filePath: string;
  sourceFile: any; // TypeScript SourceFile
  artifacts: AngularArtifact[];
}

export interface AnalysisResult {
  unused: AngularArtifact[];
  possibleUnused: AngularArtifact[];
  used: AngularArtifact[];
  total: number;
}

export interface AnalysisReport {
  components: AnalysisResult;
  services: AnalysisResult;
  pipes: AnalysisResult;
  modules: AnalysisResult;
  directives: AnalysisResult;
  totalUnused: number;
  totalPossibleUnused: number;
}

export interface ScanOptions {
  path: string;
  excludePatterns?: string[];
}

export interface AnalyzeOptions extends ScanOptions {
  detailed?: boolean;
  type?: AngularArtifactType;
}
