/**
 * Angular template parser for extracting component/directive/pipe usage
 */

import { parseTemplate, TmplAstElement, TmplAstBoundAttribute, TmplAstTextAttribute } from '@angular/compiler';
import { readFile } from 'fs/promises';
import ts from 'typescript';

export interface TemplateUsage {
  selector: string;
  type: 'element' | 'attribute' | 'pipe';
  line?: number;
  filePath: string;
}

export class TemplateParser {
  /**
   * Parse HTML template file
   */
  async parseTemplateFile(filePath: string): Promise<TemplateUsage[]> {
    const content = await readFile(filePath, 'utf-8');
    return this.parseTemplateString(content, filePath);
  }

  /**
   * Parse inline template from component TypeScript file
   */
  parseInlineTemplate(sourceFile: ts.SourceFile, filePath: string): TemplateUsage[] {
    let templateString = '';
    
    const visit = (node: ts.Node) => {
      // Find @Component decorator with template property
      if (ts.isDecorator(node)) {
        const expression = node.expression;
        if (ts.isCallExpression(expression) && expression.arguments.length > 0) {
          const config = expression.arguments[0];
          if (ts.isObjectLiteralExpression(config)) {
            for (const property of config.properties) {
              if (ts.isPropertyAssignment(property) && 
                  ts.isIdentifier(property.name) && 
                  property.name.getText() === 'template') {
                if (ts.isStringLiteral(property.initializer) || 
                    ts.isNoSubstitutionTemplateLiteral(property.initializer)) {
                  templateString = property.initializer.text;
                }
              }
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };

    visit(sourceFile);

    if (!templateString) {
      return [];
    }

    return this.parseTemplateString(templateString, filePath);
  }

  /**
   * Parse template string and extract usages
   */
  private parseTemplateString(template: string, filePath: string): TemplateUsage[] {
    let usages: TemplateUsage[] = [];

    if (!template.trim()) {
      return usages;
    }

    try {
      const result = parseTemplate(template, filePath, {
        preserveWhitespaces: true,
        leadingTriviaChars: [],
      });

      if (result.errors && result.errors.length > 0) {
        // Template has errors, fall back to regex parsing
        return this.parseTemplateWithRegex(template, filePath);
      }

      // Extract element selectors (components/directives) from Angular compiler
      const extractFromNodes = (nodes: any[]): void => {
        for (const node of nodes) {
          if (node instanceof TmplAstElement) {
            // Only record element if it's NOT a standard HTML element
            if (!this.isStandardHtmlTag(node.name)) {
              usages.push({
                selector: node.name,
                type: 'element',
                line: node.sourceSpan?.start?.line,
                filePath,
              });
            }

            // Recursively process children
            if (node.children) {
              extractFromNodes(node.children);
            }
          }
        }
      };

      extractFromNodes(result.nodes);

    } catch (error) {
      // If Angular compiler fails, fall back to regex parsing
      return this.parseTemplateWithRegex(template, filePath);
    }

    // Always augment with regex-based extraction to catch app-*, lib-*, etc.
    // This ensures we don't miss components
    usages = usages.concat(this.parseTemplateWithRegex(template, filePath));

    // Extract pipe usage from the raw template
    // Use regex to find pipes
    const pipePattern = /\|\s*([\w-]+)/g;
    let match;
    while ((match = pipePattern.exec(template)) !== null) {
      const pipeName = match[1];
      // Skip built-in pipes
      if (!this.isBuiltInPipe(pipeName)) {
        usages.push({
          selector: pipeName,
          type: 'pipe',
          filePath,
        });
      }
    }

    // Extract structural directives: *ngIf, *ngFor, *appCustom etc
    const structuralPattern = /\*(\w+)\b/g;
    while ((match = structuralPattern.exec(template)) !== null) {
      const directive = match[1];
      // Only record custom directives (starting with app, custom, lib, etc)
      if (/^(app|custom|lib)[A-Z]/.test(directive)) {
        // Check if not already added
        if (!usages.some(u => u.selector === directive)) {
          usages.push({
            selector: directive,
            type: 'attribute',
            filePath,
          });
        }
      }
    }

    // Deduplicate usages
    const seen = new Set();
    usages = usages.filter(usage => {
      const key = `${usage.selector}|${usage.type}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    return usages;
  }

  /**
   * Fallback: Parse template using regex patterns
   */
  private parseTemplateWithRegex(template: string, filePath: string): TemplateUsage[] {
    const usages: TemplateUsage[] = [];

    // Match element tags: <app-header>, <custom-component>, <app-*>
    // Only match tags with lowercase letters or hyphens, starting with app- or custom- or lib-
    const elementPattern = /<((?:app|custom|lib|nz|mat|ng)-[\w-]*)/gi;
    let match;
    
    while ((match = elementPattern.exec(template)) !== null) {
      const tagName = match[1].toLowerCase();
      usages.push({
        selector: tagName,
        type: 'element',
        filePath,
      });
    }

    // Match structural directives: *ngIf, *ngFor, *ngSwitch
    const structuralPattern = /\*(\w+)\b/g;
    while ((match = structuralPattern.exec(template)) !== null) {
      const directive = match[1];
      // Only record known Angular directives
      if (directive.startsWith('ng') || this.isCustomDirective(directive)) {
        usages.push({
          selector: directive,
          type: 'attribute',
          filePath,
        });
      }
    }

    // Match attribute directives that start with known prefixes: appXxx, [appXxx], [(appXxx)]
    const attrDirectivePattern = /[\[\(]+(app[\w-]+)/gi;
    while ((match = attrDirectivePattern.exec(template)) !== null) {
      const directive = match[1].toLowerCase();
      usages.push({
        selector: directive,
        type: 'attribute',
        filePath,
      });
    }

    // Match pipes: | pipeName, | customPipe
    const pipePattern = /\|\s*([\w-]+)/g;
    while ((match = pipePattern.exec(template)) !== null) {
      const pipeName = match[1];
      // Skip built-in pipes
      if (!this.isBuiltInPipe(pipeName)) {
        usages.push({
          selector: pipeName,
          type: 'pipe',
          filePath,
        });
      }
    }

    return usages;
  }

  /**
   * Check if string is a known custom directive (heuristic check)
   */
  private isCustomDirective(name: string): boolean {
    // Custom directives usually start with app, custom, or lib followed by uppercase
    return /^(app|custom|lib)[A-Z]/.test(name);
  }

  /**
   * Check if tag is a standard HTML element
   */
  private isStandardHtmlTag(tagName: string): boolean {
    const standardTags = new Set([
      'a', 'abbr', 'address', 'area', 'article', 'aside', 'audio',
      'b', 'base', 'bdo', 'blockquote', 'body', 'br', 'button',
      'canvas', 'caption', 'cite', 'code', 'col', 'colgroup',
      'data', 'datalist', 'dd', 'del', 'details', 'dfn', 'dialog', 'div', 'dl', 'dt',
      'em', 'embed',
      'fieldset', 'figcaption', 'figure', 'footer', 'form',
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hgroup', 'hr', 'html',
      'i', 'iframe', 'img', 'input', 'ins',
      'kbd', 'keygen',
      'label', 'legend', 'li', 'link',
      'main', 'map', 'mark', 'menu', 'menuitem', 'meta', 'meter',
      'nav', 'noscript',
      'object', 'ol', 'optgroup', 'option', 'output',
      'p', 'param', 'picture', 'pre', 'progress',
      'q',
      'rp', 'rt', 'ruby',
      's', 'samp', 'script', 'section', 'select', 'slot', 'small', 'source', 'span', 'strong', 'style', 'sub', 'summary', 'sup',
      'table', 'tbody', 'td', 'template', 'textarea', 'tfoot', 'th', 'thead', 'time', 'title', 'tr', 'track',
      'u', 'ul',
      'var', 'video',
      'wbr',
    ]);

    return standardTags.has(tagName.toLowerCase());
  }

  /**
   * Check if string is a built-in Angular pipe
   */
  private isBuiltInPipe(name: string): boolean {
    const builtInPipes = new Set([
      'async', 'currency', 'date', 'decimal', 'i18n', 'json',
      'keyvalue', 'lowercase', 'number', 'percent', 'slice',
      'titlecase', 'uppercase', 'translate', 'safe', 'sanitize',
      // Add common third-party pipes
      'translate', // ngx-translate
    ]);
    return builtInPipes.has(name.toLowerCase());
  }
}
