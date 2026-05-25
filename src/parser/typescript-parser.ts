/**
 * TypeScript parser for extracting Angular artifacts
 */

import ts from 'typescript';
import { readFile } from 'fs/promises';
import type { AngularArtifact, AngularArtifactType, ParsedFile } from '../types.js';

export class TypeScriptParser {
  /**
   * Parse a TypeScript file and extract Angular artifacts
   */
  async parseFile(filePath: string): Promise<ParsedFile> {
    const content = await readFile(filePath, 'utf-8');
    const sourceFile = ts.createSourceFile(
      filePath,
      content,
      ts.ScriptTarget.Latest,
      true
    );
    const arrayAliasMap = this.buildArrayAliasMap(sourceFile);

    const artifacts: AngularArtifact[] = [];

    const visit = (node: ts.Node) => {
      if (ts.isClassDeclaration(node) && node.name) {
        const artifact = this.extractAngularArtifact(node, filePath, arrayAliasMap);
        if (artifact) {
          artifacts.push(artifact);
        }
      }
      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    return {
      filePath,
      sourceFile,
      artifacts,
    };
  }

  /**
   * Extract Angular artifact from a class declaration
   */
  private extractAngularArtifact(
    node: ts.ClassDeclaration,
    filePath: string,
    arrayAliasMap: Map<string, string[]>
  ): AngularArtifact | null {
    if (!node.modifiers) return null;

    const decorators = ts.getDecorators?.(node) || (node as any).decorators;
    if (!decorators) return null;

    for (const decorator of decorators) {
      const decoratorName = this.getDecoratorName(decorator);
      
      if (!decoratorName) continue;

      const type = this.getArtifactType(decoratorName);
      if (!type) continue;

      const className = node.name?.getText() || '';
      const metadata = this.extractDecoratorMetadata(decorator, arrayAliasMap);

      return {
        type,
        name: className,
        filePath,
        className,
        selector: metadata.selector,
        standalone: metadata.standalone,
        exports: metadata.exports || [],
        declarations: metadata.declarations || [],
        imports: metadata.imports || [],
        providers: metadata.providers || [],
        providedIn: metadata.providedIn,
        usages: [],
      };
    }

    return null;
  }

  /**
   * Get decorator name from decorator node
   */
  private getDecoratorName(decorator: ts.Decorator): string | null {
    const expression = decorator.expression;

    if (ts.isCallExpression(expression)) {
      const identifier = expression.expression;
      if (ts.isIdentifier(identifier)) {
        return identifier.getText();
      }
    } else if (ts.isIdentifier(expression)) {
      return expression.getText();
    }

    return null;
  }

  /**
   * Map decorator name to artifact type
   */
  private getArtifactType(decoratorName: string): AngularArtifactType | null {
    const mapping: Record<string, AngularArtifactType> = {
      Component: 'component',
      Injectable: 'service',
      Pipe: 'pipe',
      NgModule: 'module',
      Directive: 'directive',
    };

    return mapping[decoratorName] || null;
  }

  /**
   * Extract metadata from decorator
   */
  private extractDecoratorMetadata(
    decorator: ts.Decorator,
    arrayAliasMap: Map<string, string[]>
  ): any {
    const metadata: any = {};

    if (!ts.isCallExpression(decorator.expression)) {
      return metadata;
    }

    const args = decorator.expression.arguments;
    if (args.length === 0) return metadata;

    const config = args[0];
    if (!ts.isObjectLiteralExpression(config)) {
      return metadata;
    }

    for (const property of config.properties) {
      if (!ts.isPropertyAssignment(property)) continue;
      if (!ts.isIdentifier(property.name)) continue;

      const key = property.name.getText();
      const value = property.initializer;

      if (key === 'selector' && ts.isStringLiteral(value)) {
        metadata.selector = value.text;
      } else if (key === 'name' && ts.isStringLiteral(value)) {
        // For @Pipe decorator, the 'name' property is the pipe name
        metadata.selector = value.text;
      } else if (key === 'standalone') {
        metadata.standalone = value.kind === ts.SyntaxKind.TrueKeyword;
      } else if (key === 'providedIn' && ts.isStringLiteral(value)) {
        metadata.providedIn = value.text;
      } else if (key === 'imports') {
        metadata.imports = this.extractMetadataArray(value, arrayAliasMap);
      } else if (key === 'exports') {
        metadata.exports = this.extractMetadataArray(value, arrayAliasMap);
      } else if (key === 'declarations') {
        metadata.declarations = this.extractMetadataArray(value, arrayAliasMap);
      } else if (key === 'providers') {
        metadata.providers = this.extractMetadataArray(value, arrayAliasMap);
      }
    }

    return metadata;
  }

  /**
   * Extract identifiers from metadata value that can be an array literal or an alias identifier
   */
  private extractMetadataArray(
    value: ts.Expression,
    arrayAliasMap: Map<string, string[]>
  ): string[] {
    if (ts.isArrayLiteralExpression(value)) {
      return this.extractArrayIdentifiers(value, arrayAliasMap);
    }

    if (ts.isIdentifier(value)) {
      const aliasValues = arrayAliasMap.get(value.text);
      if (aliasValues && aliasValues.length > 0) {
        return [...new Set(aliasValues)];
      }
      return [value.text];
    }

    return [];
  }

  /**
   * Extract identifiers from array literal
   */
  private extractArrayIdentifiers(
    arrayLiteral: ts.ArrayLiteralExpression,
    arrayAliasMap: Map<string, string[]>
  ): string[] {
    const identifiers: string[] = [];

    for (const element of arrayLiteral.elements) {
      if (ts.isIdentifier(element)) {
        const aliasValues = arrayAliasMap.get(element.text);
        if (aliasValues && aliasValues.length > 0) {
          identifiers.push(...aliasValues);
        } else {
          identifiers.push(element.getText());
        }
      } else if (ts.isPropertyAccessExpression(element)) {
        // Handle cases like CommonModule, FormsModule
        identifiers.push(element.getText());
      } else if (ts.isSpreadElement(element) && ts.isIdentifier(element.expression)) {
        const aliasValues = arrayAliasMap.get(element.expression.text);
        if (aliasValues && aliasValues.length > 0) {
          identifiers.push(...aliasValues);
        }
      }
    }

    return [...new Set(identifiers)];
  }

  /**
   * Build map of top-level const array aliases to flattened identifier lists
   */
  private buildArrayAliasMap(sourceFile: ts.SourceFile): Map<string, string[]> {
    const aliasMap = new Map<string, string[]>();
    const pending = new Map<string, ts.ArrayLiteralExpression>();

    for (const statement of sourceFile.statements) {
      if (!ts.isVariableStatement(statement)) continue;

      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name)) continue;
        if (!declaration.initializer || !ts.isArrayLiteralExpression(declaration.initializer)) continue;

        pending.set(declaration.name.text, declaration.initializer);
      }
    }

    const resolveAlias = (name: string, stack: Set<string>): string[] => {
      if (aliasMap.has(name)) {
        return aliasMap.get(name) ?? [];
      }

      if (stack.has(name)) {
        return [];
      }

      const arrayLiteral = pending.get(name);
      if (!arrayLiteral) {
        return [];
      }

      stack.add(name);
      const values: string[] = [];

      for (const element of arrayLiteral.elements) {
        if (ts.isIdentifier(element)) {
          const nested = resolveAlias(element.text, stack);
          if (nested.length > 0) {
            values.push(...nested);
          } else {
            values.push(element.text);
          }
        } else if (ts.isPropertyAccessExpression(element)) {
          values.push(element.getText());
        } else if (ts.isSpreadElement(element) && ts.isIdentifier(element.expression)) {
          values.push(...resolveAlias(element.expression.text, stack));
        }
      }

      stack.delete(name);
      const deduped = [...new Set(values)];
      aliasMap.set(name, deduped);
      return deduped;
    };

    for (const name of pending.keys()) {
      resolveAlias(name, new Set());
    }

    return aliasMap;
  }

  /**
   * Extract all imports from a file
   */
  extractImports(sourceFile: ts.SourceFile): Map<string, string> {
    const imports = new Map<string, string>();

    const visit = (node: ts.Node) => {
      if (ts.isImportDeclaration(node)) {
        const importClause = node.importClause;
        if (!importClause) return;

        const moduleSpecifier = node.moduleSpecifier;
        if (!ts.isStringLiteral(moduleSpecifier)) return;

        const modulePath = moduleSpecifier.text;

        // Named imports
        if (importClause.namedBindings && ts.isNamedImports(importClause.namedBindings)) {
          for (const element of importClause.namedBindings.elements) {
            imports.set(element.name.getText(), modulePath);
          }
        }

        // Default import
        if (importClause.name) {
          imports.set(importClause.name.getText(), modulePath);
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    return imports;
  }

  /**
   * Extract routing configuration
   */
  extractRoutes(sourceFile: ts.SourceFile): Array<{ component: string; path: string }> {
    return this.extractRouteReferences(sourceFile).components;
  }

  /**
   * Extract route components and guard/resolver service references
   */
  extractRouteReferences(sourceFile: ts.SourceFile): {
    components: Array<{ component: string; path: string }>;
    services: Array<{ service: string; path: string; kind: string }>;
  } {
    const components: Array<{ component: string; path: string }> = [];
    const services: Array<{ service: string; path: string; kind: string }> = [];

    const routeArrayMap = new Map<string, ts.ArrayLiteralExpression>();

    for (const statement of sourceFile.statements) {
      if (!ts.isVariableStatement(statement)) continue;

      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name)) continue;
        if (!declaration.initializer || !ts.isArrayLiteralExpression(declaration.initializer)) continue;

        routeArrayMap.set(declaration.name.text, declaration.initializer);
      }
    }

    const parseIdentifierArray = (arrayNode: ts.ArrayLiteralExpression): string[] => {
      const values: string[] = [];
      for (const element of arrayNode.elements) {
        if (ts.isIdentifier(element)) {
          values.push(element.text);
        }
      }
      return values;
    };

    const parseResolveMap = (resolveObject: ts.ObjectLiteralExpression): string[] => {
      const values: string[] = [];
      for (const property of resolveObject.properties) {
        if (!ts.isPropertyAssignment(property)) continue;

        const initializer = property.initializer;
        if (ts.isIdentifier(initializer)) {
          values.push(initializer.text);
        } else if (ts.isArrayLiteralExpression(initializer)) {
          values.push(...parseIdentifierArray(initializer));
        }
      }
      return values;
    };

    const parseRouteArray = (arrayNode: ts.ArrayLiteralExpression): void => {
      for (const element of arrayNode.elements) {
        if (!ts.isObjectLiteralExpression(element)) continue;

        let path = '';
        let component = '';

        for (const property of element.properties) {
          if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) continue;

          const key = property.name.getText();
          const value = property.initializer;

          if (key === 'path' && ts.isStringLiteral(value)) {
            path = value.text;
          } else if (key === 'component' && ts.isIdentifier(value)) {
            component = value.getText();
          } else if (
            ['canActivate', 'canActivateChild', 'canDeactivate', 'canLoad', 'canMatch'].includes(key) &&
            ts.isArrayLiteralExpression(value)
          ) {
            const guards = parseIdentifierArray(value);
            for (const guard of guards) {
              services.push({ service: guard, path, kind: key });
            }
          } else if (key === 'resolve' && ts.isObjectLiteralExpression(value)) {
            const resolvers = parseResolveMap(value);
            for (const resolver of resolvers) {
              services.push({ service: resolver, path, kind: 'resolve' });
            }
          } else if (key === 'children' && ts.isArrayLiteralExpression(value)) {
            parseRouteArray(value);
          }
        }

        if (component) {
          components.push({ component, path });
        }
      }
    };

    const parseRoutesArgument = (arg: ts.Expression): void => {
      if (ts.isArrayLiteralExpression(arg)) {
        parseRouteArray(arg);
        return;
      }

      if (ts.isIdentifier(arg)) {
        const mapped = routeArrayMap.get(arg.text);
        if (mapped) {
          parseRouteArray(mapped);
        }
      }
    };

    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        // RouterModule.forRoot(routes) / RouterModule.forChild(routes)
        if (
          ts.isPropertyAccessExpression(node.expression) &&
          ts.isIdentifier(node.expression.expression) &&
          node.expression.expression.text === 'RouterModule' &&
          (node.expression.name.text === 'forRoot' || node.expression.name.text === 'forChild') &&
          node.arguments.length > 0
        ) {
          parseRoutesArgument(node.arguments[0]);
        }

        // provideRouter(routes)
        if (
          ts.isIdentifier(node.expression) &&
          node.expression.text === 'provideRouter' &&
          node.arguments.length > 0
        ) {
          parseRoutesArgument(node.arguments[0]);
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    return {
      components,
      services,
    };
  }
}
