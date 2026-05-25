/**
 * File scanner for discovering Angular project files
 */

import { glob } from 'glob';
import { readFile } from 'fs/promises';
import { resolve, join } from 'path';
import type { ScanOptions } from '../types.js';

export class FileScanner {
  private path: string;
  private excludePatterns: string[];

  constructor(options: ScanOptions) {
    this.path = resolve(options.path);
    this.excludePatterns = options.excludePatterns || [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/*.spec.ts',
      '**/*.test.ts',
      '**/e2e/**',
    ];
  }

  /**
   * Scan for all TypeScript files in the Angular project
   */
  async scanTypeScriptFiles(): Promise<string[]> {
    const pattern = '**/*.ts';
    const files = await glob(pattern, {
      cwd: this.path,
      absolute: true,
      ignore: this.excludePatterns,
    });

    return files;
  }

  /**
   * Scan for all HTML template files
   */
  async scanTemplateFiles(): Promise<string[]> {
    const pattern = '**/*.html';
    const files = await glob(pattern, {
      cwd: this.path,
      absolute: true,
      ignore: this.excludePatterns,
    });

    return files;
  }

  /**
   * Find Angular configuration file (angular.json)
   */
  async findAngularConfig(): Promise<string | null> {
    const configPath = join(this.path, 'angular.json');
    try {
      await readFile(configPath, 'utf-8');
      return configPath;
    } catch {
      return null;
    }
  }

  /**
   * Find TypeScript configuration file (tsconfig.json)
   */
  async findTsConfig(): Promise<string | null> {
    const patterns = ['tsconfig.json', 'tsconfig.app.json'];
    
    for (const pattern of patterns) {
      const configPath = join(this.path, pattern);
      try {
        await readFile(configPath, 'utf-8');
        return configPath;
      } catch {
        continue;
      }
    }
    
    return null;
  }

  /**
   * Check if path is a valid Angular project
   */
  async isAngularProject(): Promise<boolean> {
    const angularConfig = await this.findAngularConfig();
    
    if (angularConfig) {
      return true;
    }

    // Check for package.json with @angular dependencies
    const packageJsonPath = join(this.path, 'package.json');
    try {
      const content = await readFile(packageJsonPath, 'utf-8');
      const packageJson = JSON.parse(content);
      const deps = {
        ...packageJson.dependencies,
        ...packageJson.devDependencies,
      };
      
      return Object.keys(deps).some(dep => dep.startsWith('@angular/'));
    } catch {
      return false;
    }
  }
}
