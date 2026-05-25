/**
 * Core usage analyzer for Angular artifacts
 */

import type { 
  AngularArtifact, 
  ParsedFile, 
  AnalysisReport,
  AnalyzeOptions,
} from '../types.js';
import ts from 'typescript';
import { FileScanner } from '../scanner/file-scanner.js';
import { TypeScriptParser } from '../parser/typescript-parser.js';
import { TemplateParser } from '../parser/template-parser.js';

export class UsageAnalyzer {
  private scanner: FileScanner;
  private tsParser: TypeScriptParser;
  private templateParser: TemplateParser;
  private artifacts: Map<string, AngularArtifact> = new Map();
  private parsedFiles: ParsedFile[] = [];
  private ngModuleFiles: Set<string> = new Set();

  constructor(options: AnalyzeOptions) {
    this.scanner = new FileScanner(options);
    this.tsParser = new TypeScriptParser();
    this.templateParser = new TemplateParser();
  }

  /**
   * Run the complete analysis
   */
  async analyze(): Promise<AnalysisReport> {
    // Verify it's an Angular project
    const isAngular = await this.scanner.isAngularProject();
    if (!isAngular) {
      throw new Error('Not an Angular project. No angular.json or @angular dependencies found.');
    }

    // Step 1: Scan and parse all TypeScript files
    console.log('📁 Scanning TypeScript files...');
    const tsFiles = await this.scanner.scanTypeScriptFiles();
    
    for (const filePath of tsFiles) {
      try {
        const parsed = await this.tsParser.parseFile(filePath);
        this.parsedFiles.push(parsed);
        
        // Store artifacts by class name for lookup
        for (const artifact of parsed.artifacts) {
          this.artifacts.set(artifact.className, artifact);
          if (artifact.type === 'module') {
            this.ngModuleFiles.add(parsed.filePath);
          }
        }
      } catch (error) {
        // Skip files that can't be parsed
        continue;
      }
    }

    console.log(`✓ Found ${this.artifacts.size} Angular artifacts`);

    // Step 2: Analyze template usage
    console.log('🔍 Analyzing template usage...');
    await this.analyzeTemplateUsage();

    // Step 3: Analyze class-level usage (imports, injections, routes)
    console.log('🔍 Analyzing code usage...');
    await this.analyzeCodeUsage();

    // Step 4: Generate report
    console.log('📊 Generating report...');
    return this.generateReport();
  }

  /**
   * Analyze template usage (selectors in HTML/inline templates)
   */
  private async analyzeTemplateUsage(): Promise<void> {
    // Parse external HTML templates
    const htmlFiles = await this.scanner.scanTemplateFiles();
    console.log(`  Found ${htmlFiles.length} HTML template files`);
    
    let templateUsagesFound = 0;
    for (const htmlFile of htmlFiles) {
      try {
        const usages = await this.templateParser.parseTemplateFile(htmlFile);
        templateUsagesFound += usages.length;
        this.recordTemplateUsages(usages, htmlFile);
      } catch (error) {
        continue;
      }
    }

    console.log(`  ✓ Found ${templateUsagesFound} selector usages in HTML templates`);

    // Parse inline templates from TypeScript files
    let inlineUsagesFound = 0;
    for (const parsed of this.parsedFiles) {
      try {
        const usages = this.templateParser.parseInlineTemplate(
          parsed.sourceFile,
          parsed.filePath
        );
        inlineUsagesFound += usages.length;
        this.recordTemplateUsages(usages, parsed.filePath);
      } catch (error) {
        continue;
      }
    }

    console.log(`  ✓ Found ${inlineUsagesFound} selector usages in inline templates`);
  }

  /**
   * Record template usages for artifacts
   */
  private recordTemplateUsages(usages: any[], filePath: string): void {
    let matched = 0;
    
    for (const usage of usages) {
      // Find artifact by selector
      for (const artifact of this.artifacts.values()) {
        if (artifact.type === 'component' || artifact.type === 'directive' || artifact.type === 'pipe') {
          // For components/directives, we need selector to match
          if (!artifact.selector) continue;
          
          if (artifact.selector === usage.selector || 
              this.matchesSelector(artifact.selector, usage.selector)) {
            
            artifact.usages.push({
              type: 'template',
              filePath,
              line: usage.line,
              context: usage.selector,
            });
            matched++;
            break; // Found a match, move to next usage
          }
        }
      }
    }

    if (process.env.DEBUG && usages.length > 0 && matched === 0) {
      console.log(`  [DEBUG] ${filePath}`);
      console.log(`          Found selectors: ${usages.map(u => u.selector).join(', ')}`);
      // Show first 5 artifacts for comparison
      const compArtifacts = Array.from(this.artifacts.values())
        .filter(a => a.type === 'component' || a.type === 'directive')
        .slice(0, 3);
      console.log(`          Sample artifacts: ${compArtifacts.map(a => a.selector || a.name).join(', ')}`);
    }
  }

  /**
   * Analyze code-level usage (imports, DI, routes)
   */
  private async analyzeCodeUsage(): Promise<void> {
    for (const parsed of this.parsedFiles) {
      // Extract route references
      const routeRefs = this.tsParser.extractRouteReferences(parsed.sourceFile);
      const routes = routeRefs.components;

      // Record routed components as used
      for (const route of routes) {
        const artifact = this.artifacts.get(route.component);
        if (artifact) {
          artifact.usages.push({
            type: 'route',
            filePath: parsed.filePath,
            context: `route: ${route.path}`,
          });
        }
      }

      // Record route guards and resolvers as used services
      for (const routeService of routeRefs.services) {
        const artifact = this.artifacts.get(routeService.service);
        if (artifact && artifact.type === 'service') {
          artifact.usages.push({
            type: 'route',
            filePath: parsed.filePath,
            context: `${routeService.kind}: ${routeService.path}`,
          });
        }
      }

      // Analyze module declarations/imports
      for (const artifact of parsed.artifacts) {
        if (artifact.type === 'module') {
          // Record declarations as module-only usage (for possible-unused classification)
          for (const declared of artifact.declarations || []) {
            const declaredArtifact = this.artifacts.get(this.extractClassName(declared));
            if (declaredArtifact &&
              (declaredArtifact.type === 'component' ||
                declaredArtifact.type === 'directive' ||
                declaredArtifact.type === 'pipe')) {
              declaredArtifact.usages.push({
                type: 'module',
                filePath: parsed.filePath,
                context: `declared in ${artifact.name}`,
              });
            }
          }

          // Record exports as module-only usage
          for (const exported of artifact.exports || []) {
            const exportedArtifact = this.artifacts.get(this.extractClassName(exported));
            if (exportedArtifact &&
              (exportedArtifact.type === 'component' ||
                exportedArtifact.type === 'directive' ||
                exportedArtifact.type === 'pipe')) {
              exportedArtifact.usages.push({
                type: 'module',
                filePath: parsed.filePath,
                context: `exported by ${artifact.name}`,
              });
            }
          }

          // Record imports as "real usage" for other modules/artifacts
          for (const imported of artifact.imports || []) {
            const importClassName = this.extractClassName(imported);
            const importedArtifact = this.artifacts.get(importClassName);
            if (importedArtifact && importedArtifact.type === 'module') {
              // Modules importing other modules count as module usage
              importedArtifact.usages.push({
                type: 'module',
                filePath: parsed.filePath,
                context: `imported by ${artifact.name}`,
              });
            }

            // Imports of declarations/pipes/directives in modules are module-only usage
            if (importedArtifact &&
              (importedArtifact.type === 'component' ||
                importedArtifact.type === 'directive' ||
                importedArtifact.type === 'pipe')) {
              importedArtifact.usages.push({
                type: 'module',
                filePath: parsed.filePath,
                context: `imported by ${artifact.name}`,
              });
            }
          }
        }

        // Standalone components/services only
        if (artifact.standalone && artifact.imports) {
          for (const imported of artifact.imports) {
            const importClassName = this.extractClassName(imported);
            const importedArtifact = this.artifacts.get(importClassName);
            if (importedArtifact && 
                (importedArtifact.type === 'directive' || 
                 importedArtifact.type === 'pipe' ||
                 importedArtifact.type === 'component')) {
              // Standalone components importing directives/pipes/components
              importedArtifact.usages.push({
                type: 'class',
                filePath: parsed.filePath,
                context: `imported by ${artifact.name}`,
              });
            }
          }
        }
      }

      // Track direct class references in TS files (e.g. modalService.show(ComponentClass))
      this.trackClassReferences(parsed);

      // Track service injections (look for constructor params and providers)
      this.trackServiceUsage(parsed);
    }
  }

  /**
   * Track direct class references in TypeScript code
   */
  private trackClassReferences(parsed: ParsedFile): void {
    const sourceFile = parsed.sourceFile as ts.SourceFile;

    const visit = (node: ts.Node) => {
      if (ts.isIdentifier(node)) {
        const artifact = this.artifacts.get(node.text);

        if (
          artifact &&
          artifact.filePath !== parsed.filePath &&
          !this.isDeclarationIdentifier(node) &&
          !this.isImportIdentifier(node)
        ) {
          // Ignore purely type-only references
          if (!this.isTypeOnlyReference(node)) {
            const line = sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1;
            const inNgModuleMetadata = this.isNgModuleMetadataReference(node);
            const inRouteComponentProperty = this.isRouteComponentReference(node);

            let usageType: 'class' | 'module' | 'route' = 'class';
            let usageContext = 'class reference';

            if (inNgModuleMetadata) {
              usageType = 'module';
              usageContext = 'ngmodule metadata reference';
            } else if (inRouteComponentProperty) {
              usageType = 'route';
              usageContext = 'route component reference';
            }

            artifact.usages.push({
              type: usageType,
              filePath: parsed.filePath,
              line,
              context: usageContext,
            });
          }
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
  }

  /**
   * Check whether identifier appears in @NgModule metadata arrays
   */
  private isNgModuleMetadataReference(node: ts.Identifier): boolean {
    let current: ts.Node | undefined = node;
    let propertyName: string | null = null;

    while (current) {
      if (ts.isPropertyAssignment(current) && ts.isIdentifier(current.name)) {
        propertyName = current.name.text;
      }

      if (ts.isCallExpression(current) && ts.isIdentifier(current.expression) && current.expression.text === 'NgModule') {
        return propertyName !== null && ['declarations', 'imports', 'exports', 'providers', 'bootstrap'].includes(propertyName);
      }

      current = current.parent;
    }

    return false;
  }

  /**
   * Check whether identifier is used as Route.component in route definitions
   */
  private isRouteComponentReference(node: ts.Identifier): boolean {
    const parent = node.parent;

    if (
      parent &&
      ts.isPropertyAssignment(parent) &&
      parent.initializer === node &&
      ts.isIdentifier(parent.name) &&
      parent.name.text === 'component'
    ) {
      return true;
    }

    // Handle nested references in route metadata (e.g. loadComponent callbacks,
    // property-access routes, forwardRef wrappers, etc.).
    const routeProperty = this.findEnclosingRouteProperty(node);
    return routeProperty !== null;
  }

  /**
   * Find the closest enclosing route-related property assignment for an identifier
   */
  private findEnclosingRouteProperty(node: ts.Identifier): ts.PropertyAssignment | null {
    const routePropertyNames = new Set([
      'component',
      'loadComponent',
      'loadChildren',
      'children',
    ]);

    let current: ts.Node | undefined = node;
    while (current) {
      if (
        ts.isPropertyAssignment(current) &&
        ts.isIdentifier(current.name) &&
        routePropertyNames.has(current.name.text) &&
        this.isRouteObjectLiteral(current.parent)
      ) {
        return current;
      }
      current = current.parent;
    }

    return null;
  }

  /**
   * Determine whether an object literal looks like an Angular route object
   */
  private isRouteObjectLiteral(node: ts.Node | undefined): node is ts.ObjectLiteralExpression {
    if (!node || !ts.isObjectLiteralExpression(node)) {
      return false;
    }

    const routeKeys = new Set([
      'path',
      'matcher',
      'component',
      'loadComponent',
      'loadChildren',
      'redirectTo',
      'children',
      'canActivate',
      'canActivateChild',
      'canDeactivate',
      'canLoad',
      'canMatch',
      'resolve',
      'outlet',
      'data',
      'pathMatch',
    ]);

    for (const property of node.properties) {
      if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) {
        continue;
      }

      if (routeKeys.has(property.name.text)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Check if identifier belongs to a declaration name
   */
  private isDeclarationIdentifier(node: ts.Identifier): boolean {
    const parent = node.parent;

    if (!parent) return false;

    return (
      (ts.isClassDeclaration(parent) && parent.name === node) ||
      (ts.isInterfaceDeclaration(parent) && parent.name === node) ||
      (ts.isTypeAliasDeclaration(parent) && parent.name === node) ||
      (ts.isEnumDeclaration(parent) && parent.name === node) ||
      (ts.isFunctionDeclaration(parent) && parent.name === node) ||
      (ts.isVariableDeclaration(parent) && parent.name === node) ||
      (ts.isParameter(parent) && parent.name === node)
    );
  }

  /**
   * Check if identifier belongs to an import declaration
   */
  private isImportIdentifier(node: ts.Identifier): boolean {
    const parent = node.parent;

    if (!parent) return false;

    return (
      ts.isImportSpecifier(parent) ||
      ts.isImportClause(parent) ||
      ts.isNamespaceImport(parent) ||
      ts.isImportEqualsDeclaration(parent)
    );
  }

  /**
   * Ignore type-only references (except constructor DI params)
   */
  private isTypeOnlyReference(node: ts.Identifier): boolean {
    const parent = node.parent;

    if (!parent) return false;

    // Constructor parameter type references should count as DI usage
    if (ts.isTypeReferenceNode(parent) && ts.isParameter(parent.parent)) {
      const parameter = parent.parent;
      const constructor = parameter.parent;
      if (ts.isConstructorDeclaration(constructor)) {
        return false;
      }
    }

    return (
      ts.isTypeReferenceNode(parent) ||
      ts.isExpressionWithTypeArguments(parent) ||
      ts.isHeritageClause(parent)
    );
  }

  /**
   * Track where services are actually used (injected)
   */
  private trackServiceUsage(parsed: ParsedFile): void {
    const sourceFile = parsed.sourceFile as ts.SourceFile;

    // Track constructor DI: constructor(private svc: SomeService)
    const visit = (node: ts.Node) => {
      if (ts.isConstructorDeclaration(node)) {
        for (const parameter of node.parameters) {
          if (parameter.type && ts.isTypeReferenceNode(parameter.type)) {
            const typeName = parameter.type.typeName;
            if (ts.isIdentifier(typeName)) {
              const serviceArtifact = this.artifacts.get(typeName.text);
              if (serviceArtifact && serviceArtifact.type === 'service') {
                const line = sourceFile.getLineAndCharacterOfPosition(typeName.getStart()).line + 1;
                serviceArtifact.usages.push({
                  type: 'injection',
                  filePath: parsed.filePath,
                  line,
                  context: 'constructor injection',
                });
              }
            }
          }
        }
      }

      // Track inject(MyService)
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'inject' &&
        node.arguments.length > 0 &&
        ts.isIdentifier(node.arguments[0])
      ) {
        const serviceArtifact = this.artifacts.get(node.arguments[0].text);
        if (serviceArtifact && serviceArtifact.type === 'service') {
          const line = sourceFile.getLineAndCharacterOfPosition(node.arguments[0].getStart()).line + 1;
          serviceArtifact.usages.push({
            type: 'injection',
            filePath: parsed.filePath,
            line,
            context: 'inject() call',
          });
        }
      }

      // Track injector.get(MyService) / TestBed.inject(MyService)
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        (node.expression.name.text === 'get' || node.expression.name.text === 'inject') &&
        node.arguments.length > 0 &&
        ts.isIdentifier(node.arguments[0])
      ) {
        const target = node.arguments[0].text;
        const serviceArtifact = this.artifacts.get(target);
        if (serviceArtifact && serviceArtifact.type === 'service') {
          const line = sourceFile.getLineAndCharacterOfPosition(node.arguments[0].getStart()).line + 1;
          serviceArtifact.usages.push({
            type: 'injection',
            filePath: parsed.filePath,
            line,
            context: `${node.expression.name.text}() call`,
          });
        }
      }

      // Track provider object usage: { useClass: MyService, deps: [MyService] }
      if (ts.isObjectLiteralExpression(node)) {
        for (const property of node.properties) {
          if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) continue;

          const key = property.name.text;
          const value = property.initializer;

          if ((key === 'useClass' || key === 'useExisting' || key === 'provide') && ts.isIdentifier(value)) {
            const serviceArtifact = this.artifacts.get(value.text);
            if (serviceArtifact && serviceArtifact.type === 'service') {
              const line = sourceFile.getLineAndCharacterOfPosition(value.getStart()).line + 1;
              serviceArtifact.usages.push({
                type: 'injection',
                filePath: parsed.filePath,
                line,
                context: `${key} provider`,
              });
            }
          }

          if (key === 'deps' && ts.isArrayLiteralExpression(value)) {
            for (const dep of value.elements) {
              if (!ts.isIdentifier(dep)) continue;
              const serviceArtifact = this.artifacts.get(dep.text);
              if (serviceArtifact && serviceArtifact.type === 'service') {
                const line = sourceFile.getLineAndCharacterOfPosition(dep.getStart()).line + 1;
                serviceArtifact.usages.push({
                  type: 'injection',
                  filePath: parsed.filePath,
                  line,
                  context: 'provider deps',
                });
              }
            }
          }
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    // This would require more advanced AST analysis to check constructors
    // For now, we'll mark services as used if they're in providers arrays
    for (const artifact of parsed.artifacts) {
      if (artifact.providers) {
        for (const provider of artifact.providers) {
          const className = this.extractClassName(provider);
          const serviceArtifact = this.artifacts.get(className);
          if (serviceArtifact && serviceArtifact.type === 'service') {
            serviceArtifact.usages.push({
              type: 'injection',
              filePath: parsed.filePath,
              context: `provided in ${artifact.name}`,
            });
          }
        }
      }
    }
  }

  /**
   * Extract class name from string (handles CommonModule, etc.)
   */
  private extractClassName(str: string): string {
    const parts = str.split('.');
    return parts[parts.length - 1];
  }

  /**
   * Check if selector matches (handle attribute selectors, pipes, etc.)
   */
  private matchesSelector(artifactSelector: string | undefined, usageSelector: string): boolean {
    if (!artifactSelector) return false;
    
    // Exact match
    if (artifactSelector === usageSelector) return true;
    
    // Handle kebab-case vs camelCase conversion (for pipes)
    // sunStatus -> sun-status, datePipe -> date-pipe
    const camelToKebab = usageSelector.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
    const kebabToCamel = artifactSelector.split('-').map((word, i) => 
      i === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1)
    ).join('');
    
    if (artifactSelector === camelToKebab || kebabToCamel === usageSelector) return true;
    
    // Handle attribute selector: [appHighlight] matches appHighlight
    const attrMatch = artifactSelector.match(/^\[(\w+)\]$/);
    if (attrMatch && attrMatch[1] === usageSelector) return true;
    
    // Handle CSS selector variations
    if (artifactSelector.replace(/[\[\]\.#]/g, '') === usageSelector) return true;
    
    return false;
  }

  /**
   * Generate analysis report
   */
  private generateReport(): AnalysisReport {
    const components: AngularArtifact[] = [];
    const services: AngularArtifact[] = [];
    const pipes: AngularArtifact[] = [];
    const modules: AngularArtifact[] = [];
    const directives: AngularArtifact[] = [];

    // Group artifacts by type
    for (const artifact of this.artifacts.values()) {
      switch (artifact.type) {
        case 'component':
          components.push(artifact);
          break;
        case 'service':
          services.push(artifact);
          break;
        case 'pipe':
          pipes.push(artifact);
          break;
        case 'module':
          modules.push(artifact);
          break;
        case 'directive':
          directives.push(artifact);
          break;
      }
    }

    // Separate used vs unused
    const createResult = (artifacts: AngularArtifact[]) => {
      const unused: AngularArtifact[] = [];
      const possibleUnused: AngularArtifact[] = [];
      const used: AngularArtifact[] = [];

      for (const artifact of artifacts) {
        const status = this.getArtifactStatus(artifact);
        if (status === 'unused') {
          unused.push(artifact);
        } else if (status === 'possible-unused') {
          possibleUnused.push(artifact);
        } else {
          used.push(artifact);
        }
      }

      return {
        unused,
        possibleUnused,
        used,
        total: artifacts.length,
      };
    };

    const report: AnalysisReport = {
      components: createResult(components),
      services: createResult(services),
      pipes: createResult(pipes),
      modules: createResult(modules),
      directives: createResult(directives),
      totalUnused: 0,
      totalPossibleUnused: 0,
    };

    report.totalUnused = 
      report.components.unused.length +
      report.services.unused.length +
      report.pipes.unused.length +
      report.modules.unused.length +
      report.directives.unused.length;

    report.totalPossibleUnused =
      report.components.possibleUnused.length +
      report.services.possibleUnused.length +
      report.pipes.possibleUnused.length +
      report.modules.possibleUnused.length +
      report.directives.possibleUnused.length;

    return report;
  }

  /**
   * Determine if an artifact is unused
   */
  private getArtifactStatus(artifact: AngularArtifact): 'used' | 'unused' | 'possible-unused' {
    // For non-standalone components: template, route, or class reference means used.
    // If only referenced from NgModule metadata, mark as possible-unused.
    if (artifact.type === 'component' && !artifact.standalone) {
      const realUsages = artifact.usages.filter(usage =>
        usage.type === 'template' ||
        usage.type === 'route' ||
        (usage.type === 'class' &&
          (!this.ngModuleFiles.has(usage.filePath) || usage.context === 'route component reference'))
      );
      if (realUsages.length > 0) {
        return 'used';
      }

      const moduleOnlyUsages = artifact.usages.filter(usage => usage.type === 'module');
      if (moduleOnlyUsages.length > 0) {
        return 'possible-unused';
      }

      return 'unused';
    }

    // For non-standalone directives: template/route/class usage means used
    if (artifact.type === 'directive' && !artifact.standalone) {
      const realUsages = artifact.usages.filter(usage =>
        usage.type === 'template' || usage.type === 'route' || usage.type === 'class'
      );
      return realUsages.length > 0 ? 'used' : 'unused';
    }

    // For standalone components/directives: template, route, or standalone imports
    if ((artifact.type === 'component' || artifact.type === 'directive') && artifact.standalone) {
      const realUsages = artifact.usages.filter(usage => 
        usage.type === 'template' || 
        usage.type === 'route' || 
        (usage.type === 'class' && usage.context?.includes('imported by'))
      );
      return realUsages.length > 0 ? 'used' : 'unused';
    }

    // For pipes: only template usage or standalone imports count
    if (artifact.type === 'pipe') {
      const realUsages = artifact.usages.filter(usage =>
        usage.type === 'template' ||
        (usage.type === 'class' && usage.context?.includes('imported by'))
      );
      return realUsages.length > 0 ? 'used' : 'unused';
    }

    // For services: injection or provision counts
    if (artifact.type === 'service') {
      const realUsages = artifact.usages.filter(usage =>
        usage.type === 'injection' || usage.type === 'route'
      );
      return realUsages.length > 0 ? 'used' : 'unused';
    }

    // For modules: only imports count
    if (artifact.type === 'module') {
      return artifact.usages.length > 0 ? 'used' : 'unused';
    }

    return artifact.usages.length > 0 ? 'used' : 'unused';
  }
}
